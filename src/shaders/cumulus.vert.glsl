attribute vec4 aPuffMeta; // x: seed, y: verticalShade (0 bottom .. 1 top), z: scale, w: opacity

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vViewDir;
varying vec4 vMeta;

void main() {
  vUv = uv;
  vMeta = aPuffMeta;

  // Instance center in render space
  vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float puffScale = aPuffMeta.z;

  // Camera-facing soft billboard basis
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

  vec3 worldPos = center + (camRight * position.x + camUp * position.y) * puffScale;
  vWorldPos = worldPos;
  vViewDir = normalize(worldPos - cameraPosition);

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
