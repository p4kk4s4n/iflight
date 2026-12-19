attribute float aWingSpan;  // 0 body/tail, 0.2..1.0 outer wingtip
attribute float aBirdPhase; // instanced flap phase

uniform float uTime;

varying vec3 vWorldNormal;
varying vec3 vColor;
varying float vViewDist;
varying vec3 vViewDir;

void main() {
  vec3 localPos = position;

  // Sinusoidal wing flap stronger toward wingtips
  float flap = sin(uTime * 8.2 + aBirdPhase);
  localPos.y += flap * aWingSpan * 0.62;
  localPos.z += abs(flap) * aWingSpan * 0.14;

  #ifdef USE_INSTANCING
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  #else
    vec4 worldPos = modelMatrix * vec4(localPos, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
  #endif

  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(0.14, 0.11, 0.08);
  #endif

  vec3 toFrag = worldPos.xyz - cameraPosition;
  vViewDist = length(toFrag);
  vViewDir = normalize(toFrag);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
