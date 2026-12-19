varying vec3 vWorldDir;

void main() {
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * mvPos;
}
