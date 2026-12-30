# SPDX-License-Identifier: GPL-3.0-only
"""Build one or both client exporters using an installed game and JDK 21."""
import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

import forge_names

HERE = Path(__file__).resolve().parent
TARGETS = {
    "forge": ("1.20.1-Forge_47.4.13", "net/minecraftforge/forge/1.20.1-47.4.13",
              forge_names.STAMP),
    "neoforge": ("1.21.1-NeoForge_21.1.264", "net/neoforged/neoforge/21.1.264",
                 "1.21.1-20240808.144430"),
}


def javac(jdk, release, classpath, out, sources, argfile):
    args = ["--release", str(release), "-proc:none", "-encoding", "UTF-8",
            "-d", out.as_posix(), "-classpath", os.pathsep.join(p.as_posix() for p in classpath)]
    args.extend(p.as_posix() for p in sorted(sources))
    argfile.write_text("".join(f'"{arg}"\n' for arg in args), encoding="utf8")
    subprocess.run([jdk / "bin/javac", "-J-Dfile.encoding=UTF-8", "@" + str(argfile)], check=True)


def libraries(mc, target, profile):
    instance, loader, stamp = TARGETS[target]
    libs = mc / "libraries"
    profile = profile or mc / "versions" / instance / (instance + ".json")
    config = json.loads(profile.read_text(encoding="utf-8-sig"))
    folder = libs / loader
    prefix = folder.parent.name + "-" + folder.name
    jars = [folder / (prefix + suffix) for suffix in ("-client.jar", "-universal.jar")]
    jars.append(libs / f"net/minecraft/client/{stamp}/client-{stamp}-srg.jar")
    if target == "forge":
        for module in ("javafmllanguage", "fmlcore"):
            jars.append(libs / f"net/minecraftforge/{module}/{folder.name}/{module}-{folder.name}.jar")
    for jar in jars:
        if not jar.is_file():
            raise FileNotFoundError(f"缺少 {instance} 的编译依赖，请检查加载器安装：{jar}")
    for item in config["libraries"]:
        path = item.get("downloads", {}).get("artifact", {}).get("path")
        if path and (libs / path).is_file():
            jars.append(libs / path)
    return list(dict.fromkeys(jars))


def build(mc, jdk, target, profile, output):
    neo = target == "neoforge"
    instance = TARGETS[target][0]
    libs = mc / "libraries"
    cp = libraries(mc, target, profile)
    java = jdk / "bin/java"
    print(f"编译 {instance}", flush=True)
    api = 'net.neoforged.neoforge' if neo else 'net.minecraftforge'
    fml = 'net.neoforged' if neo else 'net.minecraftforge'
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        if not neo:
            # Compile against both readable jars, with patched Forge classes first.
            readable = [d / "patched.jar", d / "vanilla.jar"]
            for original, renamed in zip((cp[0], cp[2]), readable):
                forge_names.rename(java, libs, d, original, renamed, cp, reverse=True)
            cp = [*readable, cp[1], *cp[3:]]
        src=(HERE/'Export.java.in').read_text(encoding='utf-8-sig').replace('SCREEN_EVENT',api+'.client.event.ScreenEvent.Init.Post')
        unwrap = ('var recipe = entry.value(); var id = entry.id();' if neo else
                  'var recipe = entry; var id = recipe.getId();')
        encode = ("""var ops = registries.createSerializationContext(com.mojang.serialization.JsonOps.INSTANCE);
                var encoded = net.minecraft.world.item.crafting.Recipe.CODEC.encodeStart(ops, recipe)
                    .getOrThrow().getAsJsonObject();""" if neo else """
                var encoded = new JsonObject();
                var serializer = recipe.getSerializer();
                var writer = Arrays.stream(serializer.getClass().getMethods())
                    .filter(m -> m.getName().equals("write") && m.getParameterCount() == 2
                        && m.getParameterTypes()[0] == JsonObject.class && m.getParameterTypes()[1].isInstance(recipe))
                    .findFirst();
                if (writer.isPresent()) {
                    writer.get().invoke(serializer, encoded, recipe);
                } else {
                    if (!(recipe instanceof net.minecraft.world.item.crafting.AbstractCookingRecipe
                            || recipe instanceof net.minecraft.world.item.crafting.StonecutterRecipe
                            || recipe instanceof net.minecraft.world.item.crafting.CraftingRecipe))
                        throw new IllegalArgumentException("serializer has no supported export");
                    var resultStack = recipe.getResultItem(registries);
                    if (resultStack.isEmpty() || recipe.isSpecial()) throw new IllegalArgumentException("dynamic output");
                    var inputs = new JsonArray();
                    boolean shaped = shapedSize(recipe, encoded);
                    for (var ingredient : recipe.getIngredients())
                        if (!ingredient.isEmpty()) inputs.add(ingredient.toJson());
                        else if (shaped) inputs.add(JsonNull.INSTANCE);
                    encoded.add("ingredients", inputs);
                    encoded.addProperty("viewer_fallback", true);
                    var output = new JsonObject();
                    output.addProperty("item", BuiltInRegistries.ITEM.getKey(resultStack.getItem()).toString());
                    output.addProperty("count", resultStack.getCount());
                    var outputs = new JsonArray(); outputs.add(output);
                    encoded.add("results", outputs);
                    if (recipe instanceof net.minecraft.world.item.crafting.AbstractCookingRecipe cooking)
                        encoded.addProperty("cookingtime", cooking.getCookingTime());
                }""")
        fallback = ("""var ops = registries.createSerializationContext(com.mojang.serialization.JsonOps.INSTANCE);
        var result = recipe.getResultItem(registries);
        if (result.isEmpty() || recipe.isSpecial()) return null;
        var data = new JsonObject();
        var inputs = new JsonArray();
        boolean shaped = shapedSize(recipe, data);
        for (var ingredient : recipe.getIngredients())
            if (!ingredient.isEmpty()) inputs.add(net.minecraft.world.item.crafting.Ingredient.CODEC.encodeStart(ops, ingredient).getOrThrow());
            else if (shaped) inputs.add(JsonNull.INSTANCE);
        data.add("ingredients", inputs);
        data.add("result", net.minecraft.world.item.ItemStack.CODEC.encodeStart(ops, result).getOrThrow());
        data.addProperty("viewer_fallback", true);
        return data;""" if neo else 'return null; // The 1.20.1 encoder above already falls back to ingredients and result.')
        src = src.replace('ITEM_TAG_FOLDER', 'item' if neo else 'items').replace('FLUID_TAG_FOLDER', 'fluid' if neo else 'fluids').replace('RECIPE_UNWRAP', unwrap).replace('RECIPE_ENCODE', encode).replace('RECIPE_FALLBACK', fallback).replace(
            'BREWING_SERVER', 'brewingOf(server.potionBrewing())' if neo else 'FORGE_BREWING').replace(
            'BREWING_CLIENT', 'brewingOf(mc.level.potionBrewing())' if neo else 'FORGE_BREWING').replace(
            'FORGE_BREWING', 'new Brewing(net.minecraftforge.common.brewing.BrewingRecipeRegistry::isValidIngredient, net.minecraftforge.common.brewing.BrewingRecipeRegistry::isValidInput, net.minecraftforge.common.brewing.BrewingRecipeRegistry::getOutput, Export::forgeMixer)').replace(
            'POTION_OF_STACK', ('stack.has(net.minecraft.core.component.DataComponents.POTION_CONTENTS) ? stack.get(net.minecraft.core.component.DataComponents.POTION_CONTENTS).potion().flatMap(h -> h.unwrapKey()).map(k -> k.location().toString()).orElse(null) : null') if neo else
            'net.minecraftforge.registries.ForgeRegistries.POTIONS.getKey(net.minecraft.world.item.alchemy.PotionUtils.getPotion(stack)) == null ? null : net.minecraftforge.registries.ForgeRegistries.POTIONS.getKey(net.minecraft.world.item.alchemy.PotionUtils.getPotion(stack)).toString()').replace(
            'POTION_STACK', 'net.minecraft.world.item.alchemy.PotionContents.createItemStack(item, potion)' if neo else 'net.minecraft.world.item.alchemy.PotionUtils.setPotion(new net.minecraft.world.item.ItemStack(item), potion.value())').replace(
            'POTION_COLOR', 'net.minecraft.world.item.alchemy.PotionContents.getColor(potion)' if neo else 'net.minecraft.world.item.alchemy.PotionUtils.getColor(potion.value())').replace(
            'POTION_NAME', 'net.minecraft.world.item.alchemy.Potion.getName(java.util.Optional.of(potion), "")' if neo else 'potion.value().getName("")').replace(
            'BREWING_HELPER', '''static Brewing brewingOf(net.minecraft.world.item.alchemy.PotionBrewing b) { return new Brewing(b::isIngredient, b::isInput, (input, ingredient) -> b.mix(ingredient, input), (input, ingredient) -> neoMixer(b, input, ingredient)); }
    /** NeoForge asks the registered brewing recipes first, then the vanilla mixes (which Create takes). */
    static boolean neoMixer(net.minecraft.world.item.alchemy.PotionBrewing b, net.minecraft.world.item.ItemStack input, net.minecraft.world.item.ItemStack ingredient) {
        for (var recipe : b.getRecipes()) {
            var out = recipe.getOutput(input.copy(), ingredient.copy());
            if (out.isEmpty()) continue;
            return recipe instanceof net.neoforged.neoforge.common.brewing.BrewingRecipe simple && createTakes(simple.getInput(), simple.getOutput(), input);
        }
        return true;
    }''' if neo else '''/** Forge asks its brewing recipes in order; the first is the vanilla mixes (which Create takes). */
    static boolean forgeMixer(net.minecraft.world.item.ItemStack input, net.minecraft.world.item.ItemStack ingredient) {
        for (var recipe : net.minecraftforge.common.brewing.BrewingRecipeRegistry.getRecipes()) {
            var out = recipe.getOutput(input.copy(), ingredient.copy());
            if (out.isEmpty()) continue;
            if (recipe instanceof net.minecraftforge.common.brewing.VanillaBrewingRecipe) return true;
            return recipe instanceof net.minecraftforge.common.brewing.BrewingRecipe simple && createTakes(simple.getInput(), simple.getOutput(), input);
        }
        return false;
    }''').replace(
            'ReflectiveOperationExceptionOrRuntime', 'RuntimeException' if neo else 'ReflectiveOperationException | RuntimeException')
        label = 'NeoForge' if neo else 'Forge'
        loader_id = label.lower()
        src = src.replace('LOADER_VERSION', f'"{label}" + {fml}.fml.ModList.get().getModContainerById("{loader_id}").map(m -> m.getModInfo().getVersion().toString()).orElse("")')
        (d/'Export.java').write_text(src,encoding='utf8')
        for template in ('Bindings', 'ExportName'):
            (d/(template+'.java')).write_bytes((HERE/(template+'.java.in')).read_bytes())
        bus=api+('.common.NeoForge' if neo else '.common.MinecraftForge')+'.EVENT_BUS'
        (d/'ViewerExport.java').write_text(f'''package blueprintviewer.exporter;
@{fml}.fml.common.Mod("viewerexport")
public class ViewerExport {{
 public ViewerExport() {{
  if ({fml}.fml.loading.FMLEnvironment.dist.isClient()) register();
 }}
 private static void register() {{ {bus}.addListener(Export::addButton); }}
}}''')
        classes=d/'classes';classes.mkdir()
        javac(jdk,21 if neo else 17,cp,classes,list(d.glob('*.java')),d/'args')
        code = d / "code.jar"
        with ZipFile(code, "w") as jar:
            for f in sorted(classes.rglob("*.class")):
                jar.write(f, f.relative_to(classes))
        if not neo:
            mapped = d / "srg.jar"
            forge_names.rename(java, libs, d, code, mapped, cp)
            code = mapped

        metadata = """modLoader="javafml"
loaderVersion="[1,)"
license="GPL-3.0-only"
[[mods]]
modId="viewerexport"
version="1.7.1"
displayName="蓝图查看器资源导出"
authors="火兵烤鸽子"
displayURL="https://github.com/RoastyPigeon/Create-Blueprint-Viewer"
"""
        manifest = "META-INF/" + ("neoforge." if neo else "") + "mods.toml"
        contents = {
            manifest: metadata.encode("utf8"),
            "LICENSE": (HERE.parent / "LICENSE").read_text(encoding="utf8").encode("utf8"),
            "pack.mcmeta": json.dumps({"pack": {"description": "Blueprint Viewer export",
                                                  "pack_format": 34 if neo else 15}}).encode(),
        }
        with ZipFile(code) as compiled:
            for name in compiled.namelist():
                if name.startswith("blueprintviewer/exporter/") and name.endswith(".class"):
                    contents[name] = compiled.read(name)
        if "blueprintviewer/exporter/ViewerExport.class" not in contents:
            raise ValueError("导出模组入口缺失")
        output.mkdir(parents=True, exist_ok=True)
        out = output / f"viewer-export-{instance}.jar"
        with ZipFile(out, "w") as jar:
            for name, data in sorted(contents.items()):
                jar.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
        print(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("minecraft", type=Path, help="包含 versions 和 libraries 的 .minecraft 目录")
    parser.add_argument("jdk", type=Path, help="JDK 21 根目录")
    parser.add_argument("--target", choices=TARGETS, help="默认同时构建两版")
    parser.add_argument("--profile", type=Path, help="自定义实例的版本 JSON 文件，需指定 --target")
    parser.add_argument("--output", type=Path, default=HERE.parent / "public/downloads")
    args = parser.parse_args()
    if args.profile and not args.target:
        parser.error("--profile 需要配合 --target 使用")
    for target in [args.target] if args.target else TARGETS:
        build(args.minecraft.resolve(), args.jdk.resolve(), target, args.profile, args.output.resolve())


if __name__ == "__main__":
    main()
