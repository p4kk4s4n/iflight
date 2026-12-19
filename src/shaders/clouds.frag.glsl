uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCloudLitColor;
uniform vec3 uCloudShadowColor;
uniform vec2 uWindOffset;
uniform float uTime;
uniform float uOpacity;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * valueNoise(p);
    p = rot * p * 2.06 + vec2(13.1, 7.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  if (dir.y <= 0.015) discard;

  // Project dome ray onto high-altitude curved cirrus plane
  float domeHeight = 1.0 / (dir.y + 0.16);
  vec2 uv = dir.xz * domeHeight * 1.15;
  vec2 drift = uWindOffset * 0.00018 + vec2(uTime * 0.0045, uTime * 0.0018);

  // Domain-warped high-altitude wispy cirrus streaks
  vec2 warp = vec2(
    fbm(uv * 0.65 + drift),
    fbm(uv * 0.65 - drift * 0.7 + vec2(4.2, 9.1))
  );
  float streaks = fbm(uv * vec2(1.1, 2.2) + warp * 0.95 + drift * 1.4);
  float wisps = fbm(uv * 2.6 - warp * 0.4 + drift * 1.8);
  float density = smoothstep(0.46, 0.78, streaks * 0.72 + wisps * 0.34);

  // Soft directional self-shadow offset toward the sun
  vec3 sunDir = normalize(uSunDir);
  vec2 sunStep = sunDir.xz * 0.085;
  float densityLit = fbm((uv + sunStep) * vec2(1.1, 2.2) + warp * 0.95 + drift * 1.4);
  float lightExposure = clamp((streaks - densityLit) * 3.8 + 0.62, 0.0, 1.0);

  // Forward-scattering silver glow toward the sun
  float cosTheta = max(dot(dir, sunDir), 0.0);
  float forwardScatter = pow(cosTheta, 6.0) * 0.75 + pow(cosTheta, 28.0) * 0.6;

  vec3 col = mix(uCloudShadowColor, uCloudLitColor, lightExposure);
  col += uSunColor * forwardScatter * (0.45 + 0.55 * (1.0 - density));

  float horizonFade = smoothstep(0.025, 0.24, dir.y);
  float alpha = density * horizonFade * uOpacity;
  if (alpha < 0.005) discard;

  gl_FragColor = vec4(col, alpha);
}
