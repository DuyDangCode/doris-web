"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { AlertLevel, Selectable3DPart } from "@/lib/types";

interface DorisScene3DProps {
  rainMmH: number;
  tideM: number;
  sensorWet: boolean;
  powerOutage: boolean;
  sensorFault: boolean;
  alertLevel: AlertLevel;
  lampDocked: boolean;
  selectedPart: Selectable3DPart;
  onSelectPart: (part: Selectable3DPart) => void;
}

const PART_LABELS: Record<Selectable3DPart, string> = {
  sky: "Bầu trời & Mây mưa (Click để chỉnh Mưa)",
  water: "Mặt nước triều (Click để chỉnh Triều Phú An)",
  sensor: "DORIS Sensor sát sàn (Click để chỉnh Cảm biến)",
  breaker: "Cầu dao điện lưới (Click để bật/tắt Mất điện)",
  station: "Trạm đèn DORIS Station (Click để điều khiển)",
};

export default function DorisScene3D({
  rainMmH,
  tideM,
  sensorWet,
  powerOutage,
  sensorFault,
  alertLevel,
  lampDocked,
  selectedPart,
  onSelectPart,
}: DorisScene3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredPart, setHoveredPart] = useState<Selectable3DPart | null>(null);

  const propsRef = useRef({
    rainMmH,
    tideM,
    sensorWet,
    powerOutage,
    sensorFault,
    alertLevel,
    lampDocked,
    selectedPart,
  });

  useEffect(() => {
    propsRef.current = {
      rainMmH,
      tideM,
      sensorWet,
      powerOutage,
      sensorFault,
      alertLevel,
      lampDocked,
      selectedPart,
    };
  }, [
    rainMmH,
    tideM,
    sensorWet,
    powerOutage,
    sensorFault,
    alertLevel,
    lampDocked,
    selectedPart,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f5f9);
    scene.fog = new THREE.FogExp2(0xf1f5f9, 0.032);

    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      100
    );
    camera.position.set(6.2, 4.4, 7.9);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.set(0, 1.65, 0);
    controls.minDistance = 4.0;
    controls.maxDistance = 15;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.95);
    scene.add(ambientLight);

    const roomLight = new THREE.DirectionalLight(0xffffff, 1.35);
    roomLight.position.set(3.5, 5.5, 4);
    roomLight.castShadow = true;
    roomLight.shadow.mapSize.set(1024, 1024);
    scene.add(roomLight);

    // Interactive groups
    const clickableMeshes: THREE.Object3D[] = [];
    const tagPart = (obj: THREE.Object3D, part: Selectable3DPart) => {
      obj.userData.part = part;
      obj.traverse((child) => {
        child.userData.part = part;
      });
      clickableMeshes.push(obj);
    };

    // Exterior Yard & Cutaway Room
    const yardFloor = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 0.2, 9.6),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.9 })
    );
    yardFloor.position.set(0, -0.1, 0);
    yardFloor.receiveShadow = true;
    scene.add(yardFloor);

    const roomFloor = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.18, 4.2),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 })
    );
    roomFloor.position.set(0, 0.09, 0);
    roomFloor.receiveShadow = true;
    scene.add(roomFloor);

    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 3.0, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.85 })
    );
    backWall.position.set(0, 1.68, -2.02);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const leftWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 3.0, 4.2),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 })
    );
    leftWall.position.set(-2.52, 1.68, 0);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    // Partial right wall leaving a doorway opening on front-right
    const rightWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 3.0, 2.3),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 })
    );
    rightWall.position.set(2.52, 1.68, -0.95);
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    const roofSlab = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.12, 4.5),
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        transparent: true,
        opacity: 0.32,
        roughness: 0.6,
      })
    );
    roofSlab.position.set(0, 3.24, 0);
    scene.add(roofSlab);

    // 1. SKY & SOFT VOLUMETRIC RAIN CLOUDS
    const cloudCanvas = document.createElement("canvas");
    cloudCanvas.width = 128;
    cloudCanvas.height = 128;
    const ctx = cloudCanvas.getContext("2d");
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      grad.addColorStop(0, "rgba(255, 255, 255, 0.96)");
      grad.addColorStop(0.45, "rgba(255, 255, 255, 0.78)");
      grad.addColorStop(0.75, "rgba(255, 255, 255, 0.32)");
      grad.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const cloudTexture = new THREE.CanvasTexture(cloudCanvas);

    const skyGroup = new THREE.Group();
    const cloudTopMat = new THREE.SpriteMaterial({
      map: cloudTexture,
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const cloudBaseMat = new THREE.SpriteMaterial({
      map: cloudTexture,
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });

    // Lower shaded base layer
    [
      [-3.8, 4.88, -1.2, 2.5, 1.45],
      [-2.5, 4.96, -0.8, 2.8, 1.6],
      [-1.1, 4.86, -1.4, 2.6, 1.45],
      [0.2, 5.0, -0.7, 3.0, 1.7],
      [1.6, 4.88, -1.2, 2.6, 1.45],
      [2.9, 4.96, -0.5, 2.8, 1.55],
      [3.9, 4.85, 0.2, 2.2, 1.35],
      [-3.1, 4.88, 0.4, 2.3, 1.4],
      [-0.7, 4.94, 0.7, 2.5, 1.45],
      [1.8, 4.86, 0.6, 2.4, 1.4],
      [-1.8, 4.92, 0.1, 2.5, 1.45],
      [0.9, 4.94, 0.0, 2.7, 1.55],
    ].forEach(([x, y, z, w, h]) => {
      const sprite = new THREE.Sprite(cloudBaseMat);
      sprite.position.set(x, y, z);
      sprite.scale.set(w, h, 1);
      skyGroup.add(sprite);
    });

    // Upper airy sunlit layer
    [
      [-3.5, 5.22, -1.1, 2.2, 1.45],
      [-2.1, 5.36, -0.7, 2.6, 1.7],
      [-0.7, 5.24, -1.2, 2.4, 1.55],
      [0.6, 5.45, -0.6, 2.8, 1.85],
      [2.0, 5.26, -1.1, 2.4, 1.55],
      [3.3, 5.32, -0.4, 2.4, 1.6],
      [-2.6, 5.18, 0.3, 2.1, 1.35],
      [-0.2, 5.28, 0.6, 2.3, 1.45],
      [2.2, 5.2, 0.5, 2.2, 1.4],
      [-1.4, 5.3, -0.1, 2.4, 1.55],
      [1.2, 5.34, -0.1, 2.5, 1.6],
      [3.8, 5.18, 0.1, 2.0, 1.35],
    ].forEach(([x, y, z, w, h]) => {
      const sprite = new THREE.Sprite(cloudTopMat);
      sprite.position.set(x, y, z);
      sprite.scale.set(w, h, 1);
      skyGroup.add(sprite);
    });

    // Invisible hitbox for reliable hover/click on the cloud canopy
    const skyHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(9.2, 1.5, 3.6),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    skyHitbox.position.set(0, 5.15, -0.5);
    skyGroup.add(skyHitbox);

    tagPart(skyGroup, "sky");
    scene.add(skyGroup);

    // Rain particles (only fall outside the roof footprint)
    const rainCount = 460;
    const rainGeo = new THREE.BufferGeometry();
    const rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 10.8;
      const rz = (Math.random() - 0.5) * 8.8;
      const overRoof = Math.abs(rx) < 2.85 && Math.abs(rz) < 2.3;
      const minY = overRoof ? 3.3 : 0.05;
      rainPositions[i * 3] = rx;
      rainPositions[i * 3 + 1] = minY + Math.random() * (4.85 - minY);
      rainPositions[i * 3 + 2] = rz;
    }
    rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0x0284c7,
      size: 0.075,
      transparent: true,
      opacity: 0,
    });
    const rainPoints = new THREE.Points(rainGeo, rainMat);
    scene.add(rainPoints);

    // 2. WATER (Surrounding floodwater that rises into the room)
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      roughness: 0.12,
      metalness: 0.08,
    });
    const waterMesh = new THREE.Mesh(
      new THREE.BoxGeometry(11.56, 1.0, 9.56),
      waterMat
    );
    waterMesh.position.set(0, 0.02, 0);
    tagPart(waterMesh, "water");
    scene.add(waterMesh);

    // 3. DORIS SENSOR (Ø60x18mm scaled for visibility)
    const sensorGroup = new THREE.Group();
    sensorGroup.position.set(1.55, 0.21, 1.15);
    const sensorBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.05, 24),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4 })
    );
    const sensorRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.245, 0.245, 0.015, 24),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.7, roughness: 0.3 })
    );
    sensorRing.position.y = 0.03;
    const sensorTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.23, 0.24, 0.04, 24),
      new THREE.MeshStandardMaterial({ color: 0x0d1a38, roughness: 0.35 })
    );
    sensorTop.position.y = 0.055;
    const sensorStatusLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    sensorStatusLed.position.y = 0.085;
    sensorGroup.add(sensorBase, sensorRing, sensorTop, sensorStatusLed);
    tagPart(sensorGroup, "sensor");
    scene.add(sensorGroup);

    // 4. BREAKER / POWER OUTLET
    const breakerGroup = new THREE.Group();
    breakerGroup.position.set(-1.55, 1.35, -1.9);
    const breakerBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.48, 0.1),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.4 })
    );
    const breakerLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    breakerLed.position.set(0, 0.12, 0.06);
    const breakerSwitch = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.16, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x0f172a })
    );
    breakerSwitch.position.set(0, -0.05, 0.06);
    breakerGroup.add(breakerBox, breakerLed, breakerSwitch);
    tagPart(breakerGroup, "breaker");
    scene.add(breakerGroup);

    // 5. DORIS STATION + LAMP
    const stationGroup = new THREE.Group();
    stationGroup.position.set(0, 1.72, -1.88);

    const stationBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.34, 0.1, 32),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35 })
    );
    stationBase.rotation.x = Math.PI / 2;

    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    const stationTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 1.05, 24),
      tubeMat
    );
    stationTube.position.set(-0.08, 0.15, 0.1);

    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    const lampMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.72, 20),
      lampMat
    );
    lampMesh.position.set(0.16, 0.12, 0.12);

    const stationLight = new THREE.PointLight(0xfbbf24, 1.8, 4.5);
    stationLight.position.set(-0.08, 0.15, 0.35);

    const floorSpotLight = new THREE.SpotLight(0xffffff, 0, 5, Math.PI / 4, 0.5);
    floorSpotLight.position.set(0, -0.2, 0.2);
    floorSpotLight.target.position.set(0, -1.6, 1.2);
    stationGroup.add(floorSpotLight.target);

    stationGroup.add(
      stationBase,
      stationTube,
      lampMesh,
      stationLight,
      floorSpotLight
    );
    tagPart(stationGroup, "station");
    scene.add(stationGroup);

    // Raycaster for hover + click
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const getHitPart = (clientX: number, clientY: number): Selectable3DPart | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, true);
      if (hits.length === 0) return null;
      return (hits[0].object.userData.part as Selectable3DPart) ?? null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const hit = getHitPart(e.clientX, e.clientY);
      setHoveredPart(hit);
      renderer.domElement.style.cursor = hit ? "pointer" : "grab";
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return; // Ignore camera drag
      const hit = getHitPart(e.clientX, e.clientY);
      if (hit) {
        onSelectPart(hit);
      }
    };

    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const handleResize = () => {
      if (!container) return;
      camera.aspect =
        container.clientWidth / Math.max(container.clientHeight, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    let animId = 0;
    const clock = new THREE.Clock();
    let currentWaterHeight = 0.04;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const p = propsRef.current;

      // Power outage lighting
      roomLight.intensity = p.powerOutage ? 0.18 : 1.35;
      ambientLight.intensity = p.powerOutage ? 0.28 : 0.95;
      (scene.background as THREE.Color).setHex(
        p.powerOutage ? 0x334155 : 0xf1f5f9
      );
      (scene.fog as THREE.FogExp2).color.setHex(
        p.powerOutage ? 0x334155 : 0xf1f5f9
      );
      (breakerLed.material as THREE.MeshBasicMaterial).color.setHex(
        p.powerOutage ? 0xef4444 : 0x22c55e
      );

      // Rain animation (exterior only)
      const rainIntensity = Math.min(p.rainMmH / 80, 1);
      rainMat.opacity = rainIntensity > 0.02 ? 0.35 + rainIntensity * 0.55 : 0;
      cloudTopMat.color.setHex(
        rainIntensity > 0.4 ? 0xcbd5e1 : rainIntensity > 0.1 ? 0xe0f2fe : 0xffffff
      );
      cloudBaseMat.color.setHex(
        rainIntensity > 0.4 ? 0x94a3b8 : rainIntensity > 0.1 ? 0xbae6fd : 0xdbeafe
      );
      if (rainIntensity > 0.02) {
        const posAttr = rainGeo.getAttribute("position") as THREE.BufferAttribute;
        const speed = 0.06 + rainIntensity * 0.12;
        for (let i = 0; i < rainCount; i++) {
          const rx = posAttr.getX(i);
          const rz = posAttr.getZ(i);
          const overRoof = Math.abs(rx) < 2.85 && Math.abs(rz) < 2.3;
          const minY = overRoof ? 3.3 : 0.05;
          let y = posAttr.getY(i) - speed;
          if (y < minY) y = 4.85;
          posAttr.setY(i, y);
        }
        posAttr.needsUpdate = true;
      }

      // Gradually rising surrounding floodwater
      const exteriorTide = Math.max(0.02, Math.min(0.17, (p.tideM - 0.8) * 0.19));
      let targetWaterHeight = exteriorTide;
      if (p.alertLevel >= 3) {
        targetWaterHeight = 0.38;
      } else if (p.sensorWet || p.alertLevel === 2) {
        targetWaterHeight = 0.26;
      }
      currentWaterHeight += (targetWaterHeight - currentWaterHeight) * 0.06;
      waterMesh.scale.y = Math.max(0.01, currentWaterHeight);
      waterMesh.position.y = currentWaterHeight / 2 + Math.sin(t * 2.2) * 0.003;

      // Sensor LED
      (sensorStatusLed.material as THREE.MeshBasicMaterial).color.setHex(
        p.sensorFault ? 0xf8fafc : p.sensorWet ? 0xf97316 : 0x22c55e
      );

      // Station LED colors by alertLevel / sensorFault
      if (p.sensorFault) {
        const blink = Math.sin(t * 2.5) > 0 ? 0.9 : 0.1;
        tubeMat.color.setHex(0xffffff);
        tubeMat.emissive.setHex(0xffffff);
        tubeMat.emissiveIntensity = blink;
        stationLight.color.setHex(0xffffff);
        stationLight.intensity = blink * 1.4;
        floorSpotLight.intensity = 0;
      } else if (p.alertLevel === 3) {
        const flash = Math.sin(t * 10) > 0 ? 1.8 : 0.2;
        tubeMat.color.setHex(0xfca5a5);
        tubeMat.emissive.setHex(0xef4444);
        tubeMat.emissiveIntensity = flash;
        stationLight.color.setHex(0xef4444);
        stationLight.intensity = flash * 1.8;
        floorSpotLight.intensity = 4.0;
      } else if (p.alertLevel === 2) {
        tubeMat.color.setHex(0xfdba74);
        tubeMat.emissive.setHex(0xff762e);
        tubeMat.emissiveIntensity = 1.2;
        stationLight.color.setHex(0xff762e);
        stationLight.intensity = 1.8;
        floorSpotLight.intensity = 0;
      } else if (p.alertLevel === 1) {
        const breathe = 0.6 + 0.5 * Math.sin(t * 2.2);
        tubeMat.color.setHex(0x7dd3fc);
        tubeMat.emissive.setHex(0x168dbd);
        tubeMat.emissiveIntensity = breathe;
        stationLight.color.setHex(0x45dde5);
        stationLight.intensity = breathe * 1.5;
        floorSpotLight.intensity = 0;
      } else {
        tubeMat.color.setHex(0xfde68a);
        tubeMat.emissive.setHex(0xf59e0b);
        tubeMat.emissiveIntensity = 0.85;
        stationLight.color.setHex(0xfbbf24);
        stationLight.intensity = 1.4;
        floorSpotLight.intensity = 0;
      }

      // DORIS Lamp detached / lit on power outage or level 3
      const lampOn = !p.lampDocked || p.powerOutage || p.alertLevel === 3;
      lampMat.emissiveIntensity = lampOn ? 1.4 : 0.1;
      lampMesh.position.z = lampOn ? 0.32 : 0.12;

      controls.update();
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      cloudTexture.dispose();
      cloudTopMat.dispose();
      cloudBaseMat.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [onSelectPart]);

  return (
    <div className="relative h-full w-full min-h-[420px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-xs">
      <div ref={containerRef} className="h-full w-full min-h-[420px]" />

      {/* Hover Tooltip */}
      {hoveredPart && (
        <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-800 shadow-md backdrop-blur">
          {PART_LABELS[hoveredPart]}
        </div>
      )}

      {/* Quick Part Selector Pills */}
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap gap-1.5">
        {(
          [
            ["sky", "Mây & Mưa"],
            ["water", "Triều Phú An"],
            ["sensor", "DORIS Sensor"],
            ["breaker", "Điện lưới"],
            ["station", "Trạm đèn DORIS"],
          ] as [Selectable3DPart, string][]
        ).map(([part, label]) => (
          <button
            key={part}
            type="button"
            onClick={() => onSelectPart(part)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              selectedPart === part
                ? "border-sky-500 bg-sky-600 text-white shadow-sm"
                : "border-slate-200 bg-white/90 text-slate-700 shadow-xs hover:border-slate-300 hover:bg-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
