import * as THREE from 'three';

/**
 * Custom GLSL Fresnel Glass Partition Shader
 * Renders crisp optical grazing-angle reflections & subtle clinical cyan edge tint
 * matching ray-traced architectural glass.
 */
export function createFresnelGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color(0xcceeff) },
      uRimColor: { value: new THREE.Color(0xffffff) },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uRimColor;
      uniform float uTime;
      varying vec3 vNormalWorld;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = abs(dot(normalize(vNormalWorld), viewDir));
        float fresnel = pow(1.0 - ndv, 2.8);

        // Subtle animated specular sheen stripe across architectural glass
        float streak = smoothstep(0.0, 0.14, sin(vUv.x * 8.0 + vWorldPos.x * 0.25) * 0.5 + 0.5);
        vec3 col = mix(uBaseColor, uRimColor, clamp(fresnel * 0.9 + streak * 0.08, 0.0, 1.0));
        float alpha = clamp(0.14 + fresnel * 0.48, 0.12, 0.62);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Custom GLSL Volumetric Light Cone Shader for overhead surgical lamps & Code Blue beacons
 */
export function createVolumetricConeMaterial(colorHex: number, opacity = 0.16): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float edge = pow(abs(dot(normalize(vNormal), normalize(vViewPos))), 1.4);
        float verticalFade = smoothstep(0.0, 0.85, vUv.y);
        float alpha = uOpacity * edge * verticalFade;
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Subtle Cinematic Grading & Soft Vignette Post-Processing Shader
 */
export const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uDarkness: { value: 0.28 },
    uWarmth: { value: 0.03 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uDarkness;
    uniform float uWarmth;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec2 centered = (vUv - 0.5) * 2.0;
      float vig = clamp(1.0 - dot(centered, centered) * uDarkness * 0.42, 0.55, 1.0);
      vec3 col = tex.rgb * vig;
      // Subtle crisp filmic contrast & clinical cool-warm split
      col = mix(col, col * vec3(1.0 + uWarmth, 1.0, 1.02), 0.5);
      gl_FragColor = vec4(col, tex.a);
    }
  `,
};
