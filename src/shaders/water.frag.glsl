uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uHorizonColor;
uniform vec2 uWindDir;
uniform float uWindSpeed;
uniform float uTime;
uniform float uSunIntensity;
uniform float uFogDensity;

varying vec2 vWorldXZ;
varying vec3 vRenderPos;
varying float vBedDepth;
varying float vViewDist;
varying vec3 vViewDir;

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

float waveHeight(vec2 p, float t) {
  vec2 driftA = uWindDir * (t * (1.2 + uWindSpeed * 0.14));
  vec2 driftB = vec2(-uWindDir.y, uWindDir.x) * (t * (0.9 + uWindSpeed * 0.09));
  float w1 = valueNoise(p * 0.085 + driftA * 0.18);
  float w2 = valueNoise(p * 0.19 - driftB * 0.24 + vec2(7.1, 3.3));
  float w3 = valueNoise(p * 0.44 + driftA * 0.42 - vec2(2.7, 9.5));
  return w1 * 0.52 + w2 * 0.32 + w3 * 0.16;
}

void main() {
  if (vBedDepth <= 0.01) discard;

  // Dual-scrolling procedural wave normal perturbation
  float eps = 0.65;
  float hC = waveHeight(vWorldXZ, uTime);
  float hX = waveHeight(vWorldXZ + vec2(eps, 0.0), uTime);
  float hZ = waveHeight(vWorldXZ + vec2(0.0, eps), uTime);

  float rippleStrength = mix(0.24, 0.52, clamp(uWindSpeed / 12.0, 0.0, 1.0));
  vec3 N = normalize(vec3((hC - hX) * rippleStrength, 1.0, (hC - hZ) * rippleStrength));

  vec3 V = normalize(-vViewDir);
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float NdotV = max(dot(N, V), 0.001);

  // Schlick Fresnel sky reflection
  float fresnel = 0.03 + 0.97 * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, N);
  float skyElev = clamp(R.y, 0.0, 1.0);
  vec3 skyReflect = mix(uHorizonColor, uSkyZenith, pow(skyElev, 0.58));

  // Beer-Lambert depth-based color absorption (turquoise shallows -> deep alpine teal/indigo)
  vec3 shallowTint = vec3(0.075, 0.28, 0.27);
  vec3 midTint     = vec3(0.022, 0.125, 0.165);
  vec3 deepTint    = vec3(0.008, 0.038, 0.072);
  float tMid = smoothstep(0.4, 3.2, vBedDepth);
  float tDeep = smoothstep(2.8, 10.5, vBedDepth);
  vec3 waterBody = mix(shallowTint, midTint, tMid);
  waterBody = mix(waterBody, deepTint, tDeep);

  // Subtle sunlit scatter inside clear turquoise shallows
  float shallowScatter = (1.0 - tDeep) * (0.35 + 0.65 * max(dot(vec3(0.0, 1.0, 0.0), L), 0.0));
  waterBody *= 0.45 + uSunIntensity * 0.42 * shallowScatter;

  vec3 color = mix(waterBody, skyReflect, clamp(fresnel * 0.92, 0.08, 0.92));

  // Sharp HDR golden sun-glitter specular trail (selectively blooms)
  float sunVis = smoothstep(-0.02, 0.06, L.y);
  float specTight = pow(max(dot(N, H), 0.0), 420.0) * 2.85;
  float specBroad = pow(max(dot(N, H), 0.0), 36.0) * 0.28;
  color += uSunColor * (specTight + specBroad) * uSunIntensity * sunVis;

  // Animated scalloped white shoreline foam
  float foamNoise = valueNoise(vWorldXZ * 0.34 + uWindDir * uTime * 0.32);
  float foamEdge = 1.0 - smoothstep(0.15, 1.75, vBedDepth + (foamNoise - 0.5) * 0.95);
  float foamWave = smoothstep(0.42, 0.72, sin(vBedDepth * 6.5 - uTime * 2.4 + foamNoise * 3.0) * 0.5 + 0.5);
  float foamMask = foamEdge * (0.45 + 0.55 * foamWave) * smoothstep(0.02, 0.22, vBedDepth);
  vec3 foamColor = (vec3(0.76, 0.80, 0.84) * (0.35 + 0.65 * uSunIntensity)) * mix(vec3(1.0), uSunColor, 0.25);
  color = mix(color, foamColor, clamp(foamMask * 0.78, 0.0, 0.82));

  // Unified aerial perspective blending into horizon haze
  float fogAmount = 1.0 - exp(-pow(vViewDist * uFogDensity, 1.32));
  float sunGlow = pow(max(dot(normalize(vViewDir), L), 0.0), 5.0);
  vec3 hazeColor = mix(uHorizonColor, uHorizonColor + uSunColor * 0.22, sunGlow * 0.6);
  color = mix(color, hazeColor, clamp(fogAmount * 0.92, 0.0, 0.96));

  // Smooth alpha shoreline transition so shallow submerged gravel shows subtly underneath
  float alpha = smoothstep(0.02, 0.85, vBedDepth);
  alpha = max(alpha, foamMask * 0.65);

  gl_FragColor = vec4(max(color, vec3(0.0)), clamp(alpha, 0.0, 0.96));
}
