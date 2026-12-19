uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uHorizonColor;
uniform vec3 uGroundBounce;
uniform float uSunIntensity;
uniform float uAmbientIntensity;
uniform float uFogDensity;

varying vec3 vWorldNormal;
varying vec3 vColor;
varying float vPartTint;
varying float vViewDist;
varying vec3 vViewDir;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(-vViewDir);

  vec3 barkCol = vec3(0.078, 0.052, 0.034);
  vec3 baseCol = mix(barkCol, vColor, vPartTint);

  // Soft wrapped diffuse lighting for rich stylized canopy volume
  float wrap = max((dot(N, L) + 0.35) / 1.35, 0.0);
  // Subtle backlit sun translucency through outer leaves/needles
  float backLight = pow(max(dot(-V, L), 0.0), 3.0) * 0.28 * vPartTint;

  float hemi = N.y * 0.5 + 0.5;
  vec3 ambient = mix(uGroundBounce, uSkyZenith, hemi) * uAmbientIntensity * 0.88;

  vec3 col = baseCol * (ambient + uSunColor * uSunIntensity * (wrap * 0.92 + backLight));

  // Unified aerial perspective matching terrain & sky dome
  float fogAmount = 1.0 - exp(-pow(vViewDist * uFogDensity, 1.32));
  float sunGlow = pow(max(dot(normalize(vViewDir), L), 0.0), 5.0);
  vec3 hazeColor = mix(uHorizonColor, uHorizonColor + uSunColor * 0.22, sunGlow * 0.6);

  col = mix(col, hazeColor, clamp(fogAmount * 0.88, 0.0, 0.96));

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
