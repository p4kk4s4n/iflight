attribute float aCanopyMask; // 0.0 trunk base -> 1.0 treetop
attribute float aPartTint;   // 0.0 bark, 1.0 needles/leaves

uniform vec2 uWorldOriginOffset;
uniform vec2 uWindDir;
uniform float uWindSpeed;
uniform float uTime;

varying vec3 vWorldNormal;
varying vec3 vColor;
varying float vPartTint;
varying float vViewDist;
varying vec3 vViewDir;

void main() {
  vec3 localPos = position;

  #ifdef USE_INSTANCING
    vec3 instBase = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec2 worldXZ = instBase.xz + uWorldOriginOffset;
    // Per-tree world-position-seeded phase (invariant across floating origin shifts)
    float phase = worldXZ.x * 0.13 + worldXZ.y * 0.17;
    float gust = sin(uTime * 1.65 + phase) + 0.45 * sin(uTime * 3.1 + phase * 1.85);
    float sway = uWindSpeed * 0.048 * pow(aCanopyMask, 1.6) * gust;
    localPos.x += uWindDir.x * sway;
    localPos.z += uWindDir.y * sway;

    vec4 mvPos = viewMatrix * modelMatrix * instanceMatrix * vec4(localPos, 1.0);
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  #else
    vec4 mvPos = modelViewMatrix * vec4(localPos, 1.0);
    vec4 worldPos = modelMatrix * vec4(localPos, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
  #endif

  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(0.08, 0.22, 0.07);
  #endif

  vPartTint = aPartTint;
  vec3 toFrag = worldPos.xyz - cameraPosition;
  vViewDist = length(toFrag);
  vViewDir = normalize(toFrag);

  gl_Position = projectionMatrix * mvPos;
}
