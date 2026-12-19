#include <common>
#include <shadowmap_pars_vertex>

attribute float aWaterMask;

uniform vec2 uWorldOriginOffset;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vWaterMask;
varying float vViewDist;
varying vec3 vViewDir;

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vec3 transformedNormal = normalize(mat3(modelViewMatrix) * normal);

  #include <shadowmap_vertex>

  // World-space coordinates invariant across floating render origin shifts
  vWorldPos = vec3(
    worldPosition.x + uWorldOriginOffset.x,
    worldPosition.y,
    worldPosition.z + uWorldOriginOffset.y
  );
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vWaterMask = aWaterMask;

  vec3 toFrag = worldPosition.xyz - cameraPosition;
  vViewDist = length(toFrag);
  vViewDir = normalize(toFrag);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
