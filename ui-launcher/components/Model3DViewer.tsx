import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

interface Model3DViewerProps {
  modelUrl: string | null;
  modelName?: string;
  onEditInBlender?: () => void;
  blenderAvailable?: boolean;
}

interface MeshStats {
  meshes: number;
  vertices: number;
  triangles: number;
  sizeText: string;
}

export default function Model3DViewer({
  modelUrl,
  modelName,
  onEditInBlender,
  blenderAvailable = false
}: Model3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<MeshStats | null>(null);

  const controlsRef = useRef<OrbitControls | null>(null);
  const rootGroupRef = useRef<THREE.Group | null>(null);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useEffect(() => {
    const group = rootGroupRef.current;
    if (!group) return;
    group.traverse((obj: any) => {
      if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m: any) => {
          if ('wireframe' in m) {
            m.wireframe = wireframe;
            m.needsUpdate = true;
          }
        });
      }
    });
  }, [wireframe]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 380;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#05050b');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.05, 500);
    camera.position.set(3.2, 2.4, 3.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 1.4;
    controlsRef.current = controls;

    // Estúdio de luzes 3-point + grade
    const hemi = new THREE.HemisphereLight('#cbd5ff', '#1e1b4b', 0.9);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight('#ffffff', 1.8);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#f59e0b', 0.85);
    rimLight.position.set(-5, 3, -5);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(10, 20, '#312e81', '#151526');
    scene.add(grid);

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);
    rootGroupRef.current = modelGroup;

    let cancelled = false;
    setError(null);
    setStats(null);

    if (modelUrl) {
      setLoading(true);
      const loader = new GLTFLoader();
      loader.load(
        modelUrl,
        (gltf) => {
          if (cancelled) return;
          const root = gltf.scene;
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxDim = Math.max(size.x, size.y, size.z, 0.001);
          const scaleFactor = 2.4 / maxDim;
          root.scale.setScalar(scaleFactor);
          root.position.set(-center.x * scaleFactor, -box.min.y * scaleFactor, -center.z * scaleFactor);

          let meshes = 0;
          let vertices = 0;
          let triangles = 0;
          root.traverse((obj: any) => {
            if (obj.isMesh) {
              meshes++;
              const geo = obj.geometry;
              if (geo?.attributes?.position) {
                vertices += geo.attributes.position.count;
                triangles += geo.index ? Math.floor(geo.index.count / 3) : Math.floor(geo.attributes.position.count / 3);
              }
              if (obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                mats.forEach((m: any) => {
                  if ('wireframe' in m) m.wireframe = wireframe;
                });
              }
            }
          });

          modelGroup.add(root);
          setStats({
            meshes,
            vertices,
            triangles,
            sizeText: `${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)}`
          });
          setLoading(false);
        },
        undefined,
        (err: any) => {
          if (cancelled) return;
          setError(err?.message || 'Falha ao carregar arquivo .GLB');
          setLoading(false);
        }
      );
    }

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 380;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (document.hidden) return;
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      modelGroup.traverse((obj: any) => {
        if (obj.isMesh) {
          obj.geometry?.dispose?.();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m: any) => m?.dispose?.());
        }
      });
      renderer.dispose();
      controlsRef.current = null;
      rootGroupRef.current = null;
    };
  }, [modelUrl]);

  return (
    <div className="w-full h-full flex flex-col bg-[#05050b] border border-[#202034] rounded-2xl overflow-hidden">
      <div className="h-9 px-3 border-b border-[#181828] bg-[#080814] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-2 truncate">
          <span className="font-bold text-cyan-300">🧊 Viewer 3D WebGL</span>
          <span className="text-gray-400 font-mono truncate">{modelName || 'Nenhum .glb selecionado'}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setWireframe(w => !w)}
            className={`px-2 py-0.5 rounded-lg border font-mono text-[10px] cursor-pointer ${
              wireframe ? 'bg-cyan-950/70 border-cyan-500/60 text-cyan-300' : 'bg-[#121222] border-[#242438] text-gray-400'
            }`}
          >
            Wireframe
          </button>
          <button
            type="button"
            onClick={() => setAutoRotate(r => !r)}
            className={`px-2 py-0.5 rounded-lg border font-mono text-[10px] cursor-pointer ${
              autoRotate ? 'bg-indigo-950/70 border-indigo-500/60 text-indigo-300' : 'bg-[#121222] border-[#242438] text-gray-400'
            }`}
          >
            Girar
          </button>
          {modelUrl && onEditInBlender && (
            <button
              type="button"
              disabled={!blenderAvailable}
              onClick={onEditInBlender}
              title={blenderAvailable ? 'Abrir este .GLB diretamente dentro do Blender' : 'Instale o Blender 4.3 primeiro'}
              className="px-2 py-0.5 rounded-lg bg-amber-600/80 hover:bg-amber-500 disabled:opacity-35 text-white font-bold text-[10px] cursor-pointer"
            >
              🎨 Editar no Blender
            </button>
          )}
        </div>
      </div>

      <div className="relative flex-1 min-h-[300px]">
        <div ref={containerRef} className="w-full h-full" />
        {!modelUrl && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 pointer-events-none">
            <span className="text-3xl mb-2">🧊</span>
            <p className="text-xs text-gray-300 font-semibold">Nenhum modelo 3D (.glb) selecionado</p>
            <p className="text-[11px] text-gray-500 mt-1 max-w-sm">
              Clique em um modelo em <b>assets/models/</b> à direita ou gere um novo modelo 3D com IA (Blender Headless) abaixo.
            </p>
          </div>
        )}
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-cyan-300 font-mono animate-pulse">
            Carregando malha 3D .GLB...
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/75 p-4 text-xs text-rose-400 font-mono text-center">
            ⚠️ {error}
          </div>
        )}
        {stats && (
          <div className="absolute bottom-2 left-2 bg-[#070712]/90 border border-white/10 rounded-lg px-2.5 py-1 text-[10px] font-mono text-gray-300 flex gap-3 pointer-events-none">
            <span>Meshes: <b className="text-cyan-300">{stats.meshes}</b></span>
            <span>Vértices: <b className="text-indigo-300">{stats.vertices.toLocaleString()}</b></span>
            <span>Triângulos: <b className="text-amber-300">{stats.triangles.toLocaleString()}</b></span>
            <span>Dim: {stats.sizeText}</span>
          </div>
        )}
      </div>
    </div>
  );
}
