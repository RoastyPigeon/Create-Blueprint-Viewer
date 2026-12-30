# SPDX-License-Identifier: GPL-3.0-only
"""Check naming and same-day collision handling without launching Minecraft."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

source = Path(__file__).parent / "ExportName.java.in"
with TemporaryDirectory() as tmp:
    root = Path(tmp)
    (root/"ExportName.java").write_bytes(source.read_bytes())
    (root/"Check.java").write_text(r"""package blueprintviewer.exporter;
import java.nio.file.*;
import java.time.LocalDate;
import java.util.*;
public class Check {
    static void expect(String actual, String expected) {
        if (!actual.equals(expected)) throw new AssertionError(actual+" vs "+expected);
    }
    public static void main(String[] args) throws Exception {
        Path d = Files.createDirectory(Path.of("files"));
        Path instance = Path.of("versions", "工厂 [测试]");
        String name = ExportName.instance(instance, "Launcher", "1.21.1","NeoForge");
        expect(name, "工厂 [测试]");
        expect(ExportName.instance(instance.resolve(".minecraft"),"dev","1.21.1","NeoForge"),name);
        expect(ExportName.instance(Path.of("1.21.1-NeoForge_21.1.264"),"糖果工坊","1.21.1","NeoForge"),"糖果工坊");
        expect(ExportName.instance(Path.of("1.20.1-Forge_47.4.13"),"1.20.1","1.20.1","Forge"),"Minecraft");
        expect(ExportName.instance(Path.of("1.21.1"),"非法:*?<>|\" 名.","1.21.1","NeoForge"),"非法_ 名");
        var day = LocalDate.parse("2026-12-27");
        for(int i=1;i<=4;i++){
            var file=ExportName.publish(Files.createTempFile(d,".export-",".tmp"),d,name,"1.21.1","NeoForge21.1",day);
            expect(file.getFileName().toString(),"查看器资源-工厂 [测试]-MC1.21.1-NeoForge21.1-2026-12-27-v"+i+".zip");
            if(i==3) Files.delete(d.resolve(file.getFileName().toString().replace("-v3.","-v2.")));
        }
        for (var parts : List.of(new String[]{"1.21.1","NeoForge21.1","1"},new String[]{"1.21.1","Forge","0"},new String[]{"1.20.1","Forge","0"})) {
            var file=ExportName.publish(Files.createTempFile(d,".export-",".tmp"),d,name,parts[0],parts[1],day.plusDays(Integer.parseInt(parts[2])));
            if(!file.getFileName().toString().endsWith("-v1.zip"))throw new AssertionError(file);
        }
        var workers = java.util.concurrent.Executors.newFixedThreadPool(4);
        var ready = new java.util.concurrent.CyclicBarrier(4);
        var results = new ArrayList<java.util.concurrent.Future<Path>>();
        try {
            for(int i=0; i<4; i++) {
                String body="client"+i;
                results.add(workers.submit(()-> {
                    var temp = Files.writeString(Files.createTempFile(d,".export-",".tmp"),body);
                    ready.await(5, java.util.concurrent.TimeUnit.SECONDS);
                    return ExportName.publish(temp,d,name,"1.21.1","NeoForge21.1",day);
                }));
            }
            var names = new HashSet<Path>();
            for (int i=0; i<4; i++) {
                var file=results.get(i).get();
                if(!names.add(file))throw new AssertionError(file);
                expect(Files.readString(file),"client"+i);
                if(!file.toString().matches(".*-v[5-8]\\.zip"))throw new AssertionError(file);
            }
        } finally {
            workers.shutdownNow();
        }
        System.out.println("Export names OK");
    }
}
""", encoding="utf8")
    subprocess.run(["javac","-encoding","UTF-8","-d",".","ExportName.java","Check.java"],cwd=root,check=True)
    subprocess.run(["java","blueprintviewer.exporter.Check"],cwd=root,check=True)
