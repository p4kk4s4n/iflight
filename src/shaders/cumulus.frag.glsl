uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCloudLitColor;
uniform vec3 uCloudShadowColor;
uniform vec3 uHorizonColor;
uniform float uFogDensity;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vViewDir;
varying vec4 vMeta;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise2(p);
    p = p * 2.13 + vec2(5.2, 1.3);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float dist = length(p);
  float seed = vMeta.x;
  float vertShade = vMeta.y;
  float opacity = vMeta.w;

  // Soft billowing silhouette perturbed by low-cost procedural noise
  float n = fbm3(p * 2.15 + vec2(seed * 7.3, seed * 13.1));
  float radial = 1.0 - smoothstep(0.28, 0.96, dist + (n - 0.5) * 0.42);
  if (radial < 0.01) discard;

  vec3 viewDir = normalize(vViewDir);
  vec3 sunDir = normalize(uSunDir);

  // Spherical normal approximation for sunlit puffy tops & shadowed flat bottoms
  float zApprox = sqrt(max(1.0 - min(dist * dist, 1.0), 0.0));
  vec3 puffNorm = normalize(vec3(p.x * 0.72, p.y * 0.78 + 0.25, zApprox));

  float sunAlign = dot(viewDir, sunDir);
  float wrapSun = clamp(dot(vec3(puffNorm.x, vertShade * 0.75 + 0.15, puffNorm.z), sunDir) * 0.5 + 0.5, 0.0, 1.0);
  float lit = clamp(vertShade * 0.62 + wrapSun * 0.42 + (n - 0.5) * 0.2, 0.0, 1.0);

  // View-aligned sunlit rim & warm Henyey-Greenstein silver lining
  float rim = pow(clamp(1.0 - zApprox, 0.0, 1.0), 2.2) * (1.0 - smoothstep(0.75, 1.0, dist));
  float g = 0.62;
  float hg = (1.0 - g * g) / (4.0 * 3.14159 * pow(max(1.0 + g * g - 2.0 * g * sunAlign, 0.02), 1.5));
  float silverLining = rim * clamp(hg * 0.85, 0.0, 1.35) + pow(max(sunAlign, 0.0), 8.0) * 0.28 * (1.0 - radial * 0.5);

  vec3 col = mix(uCloudShadowColor, uCloudLitColor, lit);
  col += uSunColor * silverLining * 0.75;

  // Aerial perspective blend into sky horizon
  float camDist = length(vWorldPos - cameraPosition);
  float fog = 1.0 - exp(-pow(camDist * uFogDensity * 0.62, 1.3));
  col = mix(col, uHorizonColor, clamp(fog * 0.82, 0.0, 0.82));

  // Soft penetration fade so clouds visibly sweep right around the wings when flying inside them
  float nearFade = smoothstep(6.0, 52.0, camDist);
  float farFade = 1.0 - smoothstep(4200.0, 6200.0, camDist);
  float alpha = radial * opacity * nearFade * farFade;
  if (alpha < 0.01) discard;

  gl_FragColor = vec4(col, alpha);
}
