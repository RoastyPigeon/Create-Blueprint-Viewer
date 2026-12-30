import type { BufferGeometry, Material } from 'three';

// Fade the lit colour, not the alpha of every triangle. Opaque parts still
// occlude the gears and shafts behind them. Glass and cutouts keep their alpha.
export function previewMaterial(source: Material, geometry: BufferGeometry) {
  const preview = source.clone();
  // Network highlighting can enable colours on a shared material after the
  // world meshes are built. The independent hand model has its own attributes.
  if (!geometry.hasAttribute('color')) preview.vertexColors = false;
  preview.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'outgoingLight = mix(outgoingLight, vec3(0.40, 0.52, 0.65), 0.115);\n#include <opaque_fragment>'
    );
  };
  preview.customProgramCacheKey = () => 'editor-preview-fade';
  return preview;
}
