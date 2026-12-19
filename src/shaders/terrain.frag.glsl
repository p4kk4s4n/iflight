#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uHorizonColor;
uniform vec3 uGroundBounce;
uniform float uSunIntensity;
uniform float uAmbientIntensity;
uniform float uFogDensity;
uniform float uWaterLevel;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vWaterMask;
varying float vViewDist;
varying vec3 vViewDir;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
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

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    v += a * valueNoise(p);
    p = rot * p * 2.07 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(-vViewDir);
  vec3 H = normalize(L + V);

  float h = vWorldPos.y;
  float slope = clamp(N.y, 0.0, 1.0);

  // Multi-octave procedural micro-detail noise (prevents flat/plastic surfaces up close)
  float macroN = fbm3(vWorldPos.xz * 0.0045);
  float medN = fbm3(vWorldPos.xz * 0.042);
  float fineN = valueNoise(vWorldPos.xz * 0.31);
  float microFade = 1.0 - smoothstep(250.0, 1900.0, vViewDist);
  float detail = mix(0.5, medN * 0.62 + fineN * 0.38, 0.55 + 0.45 * microFade);

  // Biome base palettes in LINEAR color space
  vec3 wetGravel = mix(vec3(0.085, 0.072, 0.056), vec3(0.16, 0.135, 0.105), detail);
  vec3 drySand   = mix(vec3(0.21, 0.175, 0.125), vec3(0.29, 0.245, 0.175), detail);
  vec3 meadow    = mix(vec3(0.068, 0.145, 0.036), vec3(0.148, 0.235, 0.055), medN * 0.65 + macroN * 0.35);
  vec3 forestFlr = mix(vec3(0.028, 0.068, 0.025), vec3(0.058, 0.112, 0.038), detail);

  // Striated granite cliff rock (horizontal bedding bands + fracture micro-detail)
  float strata = sin(h * 0.42 + macroN * 4.5) * 0.5 + 0.5;
  float strataFine = sin(h * 1.9 + medN * 3.0) * 0.5 + 0.5;
  vec3 rockDark = vec3(0.092, 0.096, 0.108);
  vec3 rockMid  = vec3(0.185, 0.182, 0.176);
  vec3 rockWarm = vec3(0.225, 0.202, 0.172);
  vec3 granite = mix(rockDark, rockMid, strata * 0.62 + detail * 0.38);
  granite = mix(granite, rockWarm, smoothstep(0.62, 0.92, strataFine) * 0.32);

  // Crisp alpine snow
  vec3 snowCol = mix(vec3(0.66, 0.72, 0.80), vec3(0.84, 0.88, 0.94), detail);

  // Splatting weights driven by elevation, slope, river moisture & noise
  float shoreWeight = 1.0 - smoothstep(uWaterLevel + 1.2, uWaterLevel + 8.5 + macroN * 4.5, h);
  float riverBankWet = vWaterMask * (1.0 - smoothstep(uWaterLevel + 0.5, uWaterLevel + 16.0, h));
  float wetZone = clamp(max(shoreWeight, riverBankWet * 0.78), 0.0, 1.0);
  float submergedWet = 1.0 - smoothstep(uWaterLevel - 1.0, uWaterLevel + 2.4, h);

  // Forest floor vs sunlit meadow
  float forestMask = smoothstep(52.0, 138.0, h + (macroN - 0.5) * 70.0) *
                     (1.0 - smoothstep(265.0, 355.0, h + (macroN - 0.5) * 45.0));
  vec3 albedo = mix(meadow, forestFlr, forestMask * 0.82);

  // Subtle golden meadow patches in lower valleys
  float warmMeadow = smoothstep(0.58, 0.85, macroN) * (1.0 - forestMask);
  albedo = mix(albedo, vec3(0.195, 0.205, 0.058), warmMeadow * 0.42);

  // Blend shoreline sand/gravel
  vec3 shoreCol = mix(drySand, wetGravel, submergedWet * 0.85 + 0.15 * riverBankWet);
  albedo = mix(albedo, shoreCol, wetZone);

  // Blend steep striated granite cliffs based on world normal slope
  float cliffWeight = 1.0 - smoothstep(0.62, 0.84, slope + (medN - 0.5) * 0.08);
  albedo = mix(albedo, granite, cliffWeight);

  // High alpine scree/rock transition before snow
  float alpineRockMask = smoothstep(195.0, 275.0, h + (macroN - 0.5) * 55.0);
  albedo = mix(albedo, granite * 1.12, alpineRockMask * 0.62);

  // Crisp alpine snow peaks (shed realistically on steep sheer cliff faces)
  float snowLine = 235.0 + (macroN - 0.5) * 75.0;
  float snowElev = smoothstep(snowLine - 38.0, snowLine + 52.0, h);
  float snowSlope = smoothstep(0.56, 0.78, slope + (medN - 0.5) * 0.10);
  float snowMask = snowElev * snowSlope;
  albedo = mix(albedo, snowCol, snowMask);

  // Micro-surface darkening & grain variation
  albedo *= 0.86 + 0.28 * detail;

  // Perturb normal slightly for tactile rocky/grassy close-up shading
  vec3 detailN = normalize(N + vec3((medN - 0.5) * 0.18, 0.0, (fineN - 0.5) * 0.18) * (0.25 + 0.75 * cliffWeight) * microFade);

  // Directional shadow factor from Three.js PCFSoftShadowMap (aircraft/tower/hangar shadows)
  float shadow = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow dirShadow = directionalLightShadows[ 0 ];
    shadow = getShadow(
      directionalShadowMap[ 0 ],
      dirShadow.shadowMapSize,
      dirShadow.shadowIntensity,
      dirShadow.shadowBias,
      dirShadow.shadowRadius,
      vDirectionalShadowCoord[ 0 ]
    );
  #endif

  float NdotL = max(dot(detailN, L), 0.0);
  float wrapDiff = max((dot(detailN, L) + 0.12) / 1.12, 0.0);

  // Hemisphere ambient light (sky dome zenith vs warm valley bounce)
  float hemi = detailN.y * 0.5 + 0.5;
  vec3 ambient = mix(uGroundBounce, uSkyZenith, hemi) * uAmbientIntensity * (0.72 + 0.28 * slope);

  // Specular highlights on alpine snow & wet shoreline gravel
  float snowSpec = pow(max(dot(detailN, H), 0.0), 48.0) * snowMask * 0.55 * NdotL;
  float wetSpec = pow(max(dot(detailN, H), 0.0), 64.0) * submergedWet * 0.45 * NdotL;

  vec3 color = albedo * (ambient + uSunColor * uSunIntensity * wrapDiff * shadow);
  color += uSunColor * (snowSpec + wetSpec) * shadow;

  // Unified aerial perspective blending distant alpine ridges seamlessly into sky horizon
  float fogAmount = 1.0 - exp(-pow(vViewDist * uFogDensity, 1.32));
  // Subtle height-based mist attenuation (valleys hold richer haze than soaring ridges)
  float valleyMist = exp(-max(h - uWaterLevel, 0.0) * 0.0022);
  float effectiveFog = clamp(fogAmount * (0.78 + 0.34 * valleyMist), 0.0, 0.96);

  // Slight forward-scattering sun warmth in distant aerial perspective
  float sunGlow = pow(max(dot(normalize(vViewDir), L), 0.0), 5.0);
  vec3 hazeColor = mix(uHorizonColor, uHorizonColor + uSunColor * 0.22, sunGlow * 0.6);

  color = mix(color, hazeColor, effectiveFog);

  gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
}
