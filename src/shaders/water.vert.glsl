attribute float aBedDepth;

uniform vec2 uWorldOriginOffset;
uniform float uTime;

varying vec2 vWorldXZ;
varying vec3 vRenderPos;
varying float vBedDepth;
varying float vViewDist;
varying vec3 vViewDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vec2 trueXZ = worldPos.xz + uWorldOriginOffset;

  // Subtle vertical surface swell so shorelines gently breathe
  float swell = sin(trueXZ.x * 0.055 + uTime * 1.1) * cos(trueXZ.y * 0.048 - uTime * 0.85) * 0.07;
  worldPos.y += swell * smoothstep(0.1, 1.5, aBedDepth);

  vWorldXZ = trueXZ;
  vRenderPos = worldPos.xyz;
  vBedDepth = aBedDepth;

  vec3 toFrag = worldPos.xyz - cameraPosition;
  vViewDist = length(toFrag);
  vViewDir = normalize(toFrag);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
