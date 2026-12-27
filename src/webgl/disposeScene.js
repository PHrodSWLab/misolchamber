/**
 * Shared WebGL lifecycle & mobile battery optimization helpers:
 * - disposeObject3D(root): recursively frees geometries, materials & GPU textures
 * - isLowPowerDevice(): detects coarse-pointer mobile / low-core / low-memory devices
 * - getMaxPixelRatio(desktopCap): caps DPR cleanly (1.25 mobile, desktopCap desktop)
 * - createFrameLimiter(fps): throttles render callbacks to save battery on mobile (30fps)
 */
const TEXTURE_KEYS = [
  'map',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'displacementMap',
  'emissiveMap',
  'envMap',
  'lightMap',
  'metalnessMap',
  'normalMap',
  'roughnessMap',
];

function disposeMaterial(mat) {
  if (!mat) return;
  TEXTURE_KEYS.forEach((key) => {
    if (mat[key]?.dispose) mat[key].dispose();
  });
  if (mat.uniforms) {
    Object.values(mat.uniforms).forEach((u) => {
      if (u?.value?.isTexture && u.value.dispose) u.value.dispose();
    });
  }
  mat.dispose?.();
}

export function disposeObject3D(root) {
  if (!root || typeof root.traverse !== 'function') return;
  root.traverse((obj) => {
    if (obj.geometry?.dispose) obj.geometry.dispose();
    if (Array.isArray(obj.material)) {
      obj.material.forEach(disposeMaterial);
    } else if (obj.material) {
      disposeMaterial(obj.material);
    }
  });
}

export function isLowPowerDevice() {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  const narrow = window.innerWidth <= 768;
  const lowCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  const lowMem = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4;
  return Boolean(coarse || narrow || lowCores || lowMem);
}

export function getMaxPixelRatio(desktopCap = 1.6) {
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const cap = isLowPowerDevice() ? Math.min(desktopCap, 1.25) : desktopCap;
  return Math.min(dpr, cap);
}

export function createFrameLimiter(mobileFps = 30) {
  let lastMs = 0;
  return (nowMs) => {
    const minDelta = isLowPowerDevice() ? 1000 / mobileFps : 0;
    if (minDelta > 0 && nowMs - lastMs < minDelta - 1) return false;
    lastMs = nowMs;
    return true;
  };
}
