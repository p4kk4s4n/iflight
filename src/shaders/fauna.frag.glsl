uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uHorizonColor;
uniform float uSunIntensity;
uniform float uAmbientIntensity;
uniform float uFogDensity;

varying vec3 vWorldNormal;
varying vec3 vColor;
varying float vViewDist;
varying vec3 vViewDir;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);

  float diff = max((dot(N, L) + 0.3) / 1.3, 0.0);
  vec3 ambient = mix(vec3(0.08, 0.08, 0.09), uSkyZenith, N.y * 0.5 + 0.5) * uAmbientIntensity;
  vec3 col = vColor * (ambient + uSunColor * uSunIntensity * diff);

  float fogAmount = 1.0 - exp(-pow(vViewDist * uFogDensity, 1.32));
  col = mix(col, uHorizonColor, clamp(fogAmount * 0.9, 0.0, 0.96));

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
