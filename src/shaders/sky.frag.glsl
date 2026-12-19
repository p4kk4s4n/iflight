uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
uniform vec3 uSunColor;
uniform float uMieIntensity;
uniform float uStarIntensity;
uniform float uTime;

varying vec3 vWorldDir;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 dir = normalize(vWorldDir);
  vec3 sunDir = normalize(uSunDir);

  float elev = clamp(dir.y, -1.0, 1.0);
  float horizonFactor = pow(1.0 - max(elev, 0.0), 3.4);
  float upperRayleigh = smoothstep(0.0, 0.72, max(elev, 0.0));

  // Base Rayleigh sky gradient (deep cobalt zenith -> glowing horizon band)
  vec3 skyCol = mix(uHorizonColor, uZenithColor, pow(upperRayleigh, 0.65));

  // Warm atmospheric scattering band along the horizon & solar azimuth
  float cosTheta = dot(dir, sunDir);
  float azimuthWarmth = pow(max(cosTheta * 0.5 + 0.5, 0.0), 2.4);
  float lowBand = exp(-max(elev, 0.0) * 7.5);
  skyCol += uSunColor * uMieIntensity * (0.15 * lowBand * (0.45 + 0.85 * azimuthWarmth));

  // Henyey-Greenstein Mie forward scattering aureole around the sun
  float g = 0.78;
  float g2 = g * g;
  float miePhase = (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5));
  skyCol += uSunColor * miePhase * uMieIntensity * 0.55 * (0.4 + 0.6 * horizonFactor);

  // Broad warm halo near the sun disc
  float halo = pow(max(cosTheta, 0.0), 85.0);
  skyCol += uSunColor * halo * uMieIntensity * 0.55;

  // Crisp HDR solar disc (triggers subtle selective UnrealBloomPass)
  float sunVis = smoothstep(-0.04, 0.02, sunDir.y);
  float sunDisc = smoothstep(0.99945, 0.99982, cosTheta);
  skyCol += uSunColor * sunDisc * 3.8 * sunVis;

  // Subtle twilight starfield (visible during dusk / blue hour)
  if (uStarIntensity > 0.01 && elev > 0.02) {
    vec3 starCell = floor(dir * 290.0);
    float rnd = hash31(starCell);
    if (rnd > 0.9945) {
      vec3 cellCenter = normalize(starCell + 0.5);
      float angularDist = length(dir - cellCenter) * 290.0;
      float starCore = exp(-angularDist * angularDist * 14.0);
      float twinkle = 0.72 + 0.28 * sin(uTime * (2.2 + rnd * 4.5) + rnd * 120.0);
      float starFade = smoothstep(0.03, 0.28, elev);
      vec3 starTint = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.92, 0.80), fract(rnd * 71.3));
      skyCol += starTint * starCore * twinkle * starFade * uStarIntensity * 1.45;
    }
  }

  // Smooth lower hemisphere bounce for water/horizon nadir
  if (elev < 0.0) {
    float groundBlend = smoothstep(0.0, -0.22, elev);
    skyCol = mix(uHorizonColor * 0.85, uGroundColor, groundBlend);
  }

  // Output linear HDR radiance (ACESFilmic + sRGB handled by OutputPass)
  gl_FragColor = vec4(max(skyCol, vec3(0.0)), 1.0);
}
