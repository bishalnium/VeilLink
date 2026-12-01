"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

export type VaultMode = "strkBTC" | "USDC" | "STRK20";

const MODE_COLORS: Record<VaultMode, { primary: number; secondary: number; accent: number }> = {
  strkBTC: { primary: 0xf7931a, secondary: 0xf4f4f0, accent: 0xfb923c },
  USDC: { primary: 0x38bdf8, secondary: 0xf4f4f0, accent: 0x0ea5e9 },
  STRK20: { primary: 0x10b981, secondary: 0xf4f4f0, accent: 0x34d399 },
};

interface VeilVault3DProps {
  mode: VaultMode;
  className?: string;
}

export default function VeilVault3D({ mode, className = "" }: VeilVault3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef<VaultMode>(mode);
  const pulseRef = useRef<number>(0);

  useEffect(() => {
    modeRef.current = mode;
    pulseRef.current = 1.0;
  }, [mode]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: "default",
      });
    } catch {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 6.4);

    // Architectural lighting (high-contrast for hardware + software WebGL)
    const ambient = new THREE.AmbientLight(0xf4f4f0, 1.25);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 5, 6);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 1.2);
    fillLight.position.set(-4, 3, 5);
    scene.add(fillLight);
    const rimLight = new THREE.PointLight(MODE_COLORS[modeRef.current].primary, 6.0, 18);
    rimLight.position.set(-3.5, -2.5, 3.8);
    scene.add(rimLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // 1. Interlocking Split-Link Torus Pair (represents On-Chain Commitment + URL #fragment Secret)
    const linkMatA = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      metalness: 0.45,
      roughness: 0.28,
      emissive: 0x334155,
      emissiveIntensity: 0.35,
    });
    const linkMatB = new THREE.MeshStandardMaterial({
      color: MODE_COLORS[modeRef.current].primary,
      metalness: 0.38,
      roughness: 0.26,
      emissive: MODE_COLORS[modeRef.current].primary,
      emissiveIntensity: 0.45,
    });

    const ringGeo = new THREE.TorusGeometry(1.05, 0.17, 24, 72);
    const ringA = new THREE.Mesh(ringGeo, linkMatA);
    ringA.position.x = -0.34;
    ringA.rotation.set(Math.PI / 5, Math.PI / 6, 0);

    const ringB = new THREE.Mesh(ringGeo, linkMatB);
    ringB.position.x = 0.34;
    ringB.rotation.set(-Math.PI / 4, -Math.PI / 5, Math.PI / 2);

    const linksGroup = new THREE.Group();
    linksGroup.add(ringA, ringB);
    rootGroup.add(linksGroup);

    // 2. Geodesic Cairo Privacy Shield (wireframe icosahedron)
    const shieldGeo = new THREE.IcosahedronGeometry(2.12, 1);
    const shieldWireGeo = new THREE.WireframeGeometry(shieldGeo);
    const shieldMat = new THREE.LineBasicMaterial({
      color: 0xf4f4f0,
      transparent: true,
      opacity: 0.16,
    });
    const shieldMesh = new THREE.LineSegments(shieldWireGeo, shieldMat);
    rootGroup.add(shieldMesh);

    // 3. Outer precision orbital ring
    const orbitGeo = new THREE.RingGeometry(2.42, 2.44, 96);
    const orbitMat = new THREE.MeshBasicMaterial({
      color: MODE_COLORS[modeRef.current].primary,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.32,
    });
    const orbitMesh = new THREE.Mesh(orbitGeo, orbitMat);
    orbitMesh.rotation.x = Math.PI / 2.6;
    rootGroup.add(orbitMesh);

    // 4. M31 / Poseidon Particle Lattice
    const particleCount = 640;
    const positions = new Float32Array(particleCount * 3);
    const baseRadii = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / particleCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 2.35 + (i % 7) * 0.12;
      baseRadii[i] = r;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    const particleMat = new THREE.PointsMaterial({
      color: MODE_COLORS[modeRef.current].primary,
      size: 0.036,
      transparent: true,
      opacity: 0.68,
      sizeAttenuation: true,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    rootGroup.add(particles);

    // Pointer interaction state (damped inertia)
    let targetRotX = 0.15;
    let targetRotY = -0.25;
    let currentRotX = 0.15;
    let currentRotY = -0.25;
    let pointerDown = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (pointerDown) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        targetRotY += dx * 0.008;
        targetRotX += dy * 0.008;
        lastX = e.clientX;
        lastY = e.clientY;
        return;
      }
      const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1;
      targetRotY = nx * 0.42;
      targetRotX = -ny * 0.32;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDown = true;
      lastX = e.clientX;
      lastY = e.clientY;
      pulseRef.current = 0.85;
    };

    const onPointerUp = () => {
      pointerDown = false;
    };

    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);

    // ResizeObserver
    const syncSize = () => {
      if (!renderer) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);

    // Visibility + Intersection pause
    let isVisible = true;
    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    io.observe(container);

    const targetColor = new THREE.Color();
    const clock = new THREE.Clock();
    let rafId = 0;

    const renderFrame = () => {
      if (!renderer) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      const palette = MODE_COLORS[modeRef.current];
      targetColor.setHex(palette.primary);

      // Smoothly lerp shader/material colors on asset mode switch
      linkMatB.color.lerp(targetColor, 0.25);
      linkMatB.emissive.lerp(targetColor, 0.25);
      rimLight.color.lerp(targetColor, 0.25);
      orbitMat.color.lerp(targetColor, 0.25);
      particleMat.color.lerp(targetColor, 0.25);
      shieldMat.color.lerp(targetColor, 0.12);

      // Decay pulse burst
      pulseRef.current = Math.max(0, pulseRef.current - dt * 1.6);
      const pulseScale = 1 + pulseRef.current * 0.08;
      rootGroup.scale.setScalar(pulseScale);

      if (!reduceMotion) {
        currentRotX += (targetRotX - currentRotX) * 0.06;
        currentRotY += (targetRotY - currentRotY) * 0.06;

        rootGroup.rotation.x = currentRotX;
        rootGroup.rotation.y = currentRotY + elapsed * 0.18;

        linksGroup.rotation.z = Math.sin(elapsed * 0.7) * 0.14;
        shieldMesh.rotation.y = -elapsed * 0.1;
        shieldMesh.rotation.x = elapsed * 0.06;
        particles.rotation.y = elapsed * 0.09;
        orbitMesh.rotation.z = elapsed * 0.25;
      }

      renderer.render(scene, camera);
    };

    const tick = () => {
      if (isVisible && !document.hidden) {
        renderFrame();
      }
      if (!reduceMotion) {
        rafId = requestAnimationFrame(tick);
      }
    };

    renderFrame();
    if (!reduceMotion) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);

      ringGeo.dispose();
      linkMatA.dispose();
      linkMatB.dispose();
      shieldGeo.dispose();
      shieldWireGeo.dispose();
      shieldMat.dispose();
      orbitGeo.dispose();
      orbitMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();

      if (renderer) {
        renderer.dispose();
        renderer.domElement.remove();
        const gl = renderer.getContext();
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full cursor-grab active:cursor-grabbing touch-none ${className}`}
      aria-label="Interactive 3D VeilLink cryptographic split-link vault"
    />
  );
}
