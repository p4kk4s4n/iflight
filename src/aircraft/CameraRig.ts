import * as THREE from 'three';
import type { CameraMode } from '../types/sim';
import type { FlightPhysics } from './FlightPhysics';
import { sampleGroundSurface } from '../world/Noise';

const MODES: readonly CameraMode[] = ['chase', 'cockpit', 'orbit'];

export class CameraRig {
  public mode: CameraMode = 'chase';
  private chasePos = new THREE.Vector3();
  private chaseLook = new THREE.Vector3();
  private initialized = false;

  // Orbit spherical state
  private orbitYaw = 0.55;
  private orbitPitch = 0.24;
  private orbitDist = 16.5;

  // Camera shake state (explosions, sonic boom, bird strikes, cloud turbulence)
  private shakeIntensity = 0;
  private shakeDecay = 3.2;
  private turbShake = 0;

  // Optional cinematic Hangar Storage override
  private cinematicActive = false;
  private cinematicPos = new THREE.Vector3();
  private cinematicLook = new THREE.Vector3();

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpDesiredPos = new THREE.Vector3();
  private readonly tmpDesiredLook = new THREE.Vector3();
  private readonly worldUp = new THREE.Vector3(0, 1, 0);

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public cycleMode(): CameraMode {
    const idx = (MODES.indexOf(this.mode) + 1) % MODES.length;
    this.mode = MODES[idx];
    return this.mode;
  }

  public addOrbitDrag(dx: number, dy: number): void {
    this.orbitYaw -= dx * 0.0065;
    this.orbitPitch = Math.max(-0.18, Math.min(1.22, this.orbitPitch + dy * 0.0055));
  }

  public addOrbitZoom(deltaY: number): void {
    this.orbitDist = Math.max(7.0, Math.min(54.0, this.orbitDist + deltaY * 0.015));
  }

  public triggerShake(intensity: number, decay = 3.0): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDecay = decay;
  }

  public setTurbulenceShake(amount: number): void {
    this.turbShake = Math.max(0, Math.min(1, amount));
  }

  public setCinematicTarget(pos: THREE.Vector3, look: THREE.Vector3): void {
    this.cinematicActive = true;
    this.cinematicPos.copy(pos);
    this.cinematicLook.copy(look);
  }

  public clearCinematicTarget(): void {
    this.cinematicActive = false;
  }

  public snapToAircraft(camera: THREE.PerspectiveCamera, physics: FlightPhysics, originX: number, originZ: number): void {
    this.initialized = false;
    this.shakeIntensity = 0;
    this.update(0.016, camera, physics, originX, originZ, 42071);
  }

  public applyOriginShift(dx: number, dz: number): void {
    this.chasePos.x -= dx;
    this.chasePos.z -= dz;
    this.chaseLook.x -= dx;
    this.chaseLook.z -= dz;
    this.cinematicPos.x -= dx;
    this.cinematicPos.z -= dz;
    this.cinematicLook.x -= dx;
    this.cinematicLook.z -= dz;
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    physics: FlightPhysics,
    originX: number,
    originZ: number,
    seed: number
  ): void {
    this.tmpPos.set(
      physics.position.x - originX,
      physics.position.y,
      physics.position.z - originZ
    );

    // Decay impulse camera shake
    this.shakeIntensity = Math.max(0, this.shakeIntensity * Math.exp(-this.shakeDecay * dt));
    const totalShake = this.shakeIntensity + this.turbShake * 0.28;

    const applyShake = () => {
      if (totalShake > 0.004) {
        const s = totalShake;
        camera.position.x += (Math.random() - 0.5) * s * 1.15;
        camera.position.y += (Math.random() - 0.5) * s * 0.95;
        camera.position.z += (Math.random() - 0.5) * s * 0.95;
      }
    };

    // Cinematic Hangar Storage Camera override
    if (this.cinematicActive) {
      camera.fov += (52 - camera.fov) * Math.min(1, dt * 4);
      camera.updateProjectionMatrix();
      camera.position.lerp(this.cinematicPos, 1 - Math.exp(-3.2 * dt));
      camera.up.copy(this.worldUp);
      camera.lookAt(this.cinematicLook);
      return;
    }

    const p = physics.profile;
    const kts = physics.airspeedMs * 1.943844;
    const targetFov =
      this.mode === 'cockpit'
        ? p.cockpitFov
        : this.mode === 'orbit'
          ? 56
          : Math.min(p.maxFov, 56 + (kts / 420) * (p.maxFov - 56) + (physics.afterburnerActive ? 4 : 0));
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4.5);
    camera.updateProjectionMatrix();

    if (this.mode === 'cockpit') {
      this.tmpDesiredPos.set(p.cockpitEye[0], p.cockpitEye[1], p.cockpitEye[2]).applyQuaternion(physics.quaternion).add(this.tmpPos);
      this.tmpDesiredLook.set(p.cockpitLook[0], p.cockpitLook[1], p.cockpitLook[2]).applyQuaternion(physics.quaternion).add(this.tmpPos);
      this.tmpUp.set(0, 1, 0).applyQuaternion(physics.quaternion);

      camera.position.copy(this.tmpDesiredPos);
      applyShake();
      camera.up.copy(this.tmpUp);
      camera.lookAt(this.tmpDesiredLook);
      return;
    }

    if (this.mode === 'orbit') {
      const cosP = Math.cos(this.orbitPitch);
      const offsetX = Math.sin(this.orbitYaw) * cosP * this.orbitDist;
      const offsetY = Math.sin(this.orbitPitch) * this.orbitDist;
      const offsetZ = Math.cos(this.orbitYaw) * cosP * this.orbitDist;

      camera.position.set(
        this.tmpPos.x + offsetX,
        this.tmpPos.y + offsetY + 0.6,
        this.tmpPos.z + offsetZ
      );

      const g = sampleGroundSurface(camera.position.x + originX, camera.position.z + originZ, seed);
      if (camera.position.y < g.height + 1.5) {
        camera.position.y = g.height + 1.5;
      }

      applyShake();
      camera.up.copy(this.worldUp);
      camera.lookAt(this.tmpPos.x, this.tmpPos.y + 0.3, this.tmpPos.z);
      return;
    }

    // Dynamic spring-damped Chase Cam (pulled back smoothly on explosion so blast fills frame!)
    const fwd = this.tmpRight.set(0, 0, -1).applyQuaternion(physics.quaternion);
    const crashPullback = physics.crashed ? 28.0 : 0;
    const tailDist = p.chaseDist + Math.min(5.0, kts * 0.012) + crashPullback;
    this.tmpDesiredPos.copy(this.tmpPos).addScaledVector(fwd, -tailDist);
    this.tmpDesiredPos.y += p.chaseHeight + (physics.crashed ? 12.0 : 0);

    this.tmpDesiredLook.copy(this.tmpPos).addScaledVector(fwd, physics.crashed ? 0 : 18.0);
    this.tmpDesiredLook.y += physics.crashed ? 4.0 : 0.9;

    if (!this.initialized) {
      this.chasePos.copy(this.tmpDesiredPos);
      this.chaseLook.copy(this.tmpDesiredLook);
      this.initialized = true;
    } else {
      const posBlend = 1 - Math.exp(-(physics.crashed ? 2.5 : 8.2) * dt);
      const lookBlend = 1 - Math.exp(-10.5 * dt);
      this.chasePos.lerp(this.tmpDesiredPos, posBlend);
      this.chaseLook.lerp(this.tmpDesiredLook, lookBlend);
    }

    const g = sampleGroundSurface(this.chasePos.x + originX, this.chasePos.z + originZ, seed);
    if (this.chasePos.y < g.height + 1.8) {
      this.chasePos.y = g.height + 1.8;
    }

    this.tmpUp.set(0, 1, 0).applyQuaternion(physics.quaternion).lerp(this.worldUp, 0.72).normalize();
    camera.position.copy(this.chasePos);
    applyShake();
    camera.up.copy(this.tmpUp);
    camera.lookAt(this.chaseLook);
  }
}
