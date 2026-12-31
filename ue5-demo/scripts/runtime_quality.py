"""Runtime graphics overrides, ordered from low-spec battery saving to native Lumen.

Apply scalability groups before individual CVars. Every mode writes the same
keys so returning from low-spec battery saving also restores shadows, texture
pool, AO, and indirect light.
- Preset 0 (省电): tuned for 4GB VRAM / integrated GPUs (GTX 1650, RTX 2050,
  Radeon 780M, Iris Xe) via 50% render scale, 768 MB streaming pool, 512 VSM
  pages, coarser Nanite pixel edge, SSAO off, and tighter light cull distance.
- Preset 1-3 (均衡/高清/极致): tuned for RTX 4060 Laptop 8GB (1080p) with zero
  temporal ghosting on the hand-held prop and zero SetByScalability collisions.
"""

#                                         省电   均衡   高清   极致
LEVELS = {
    # Scalability groups FIRST; Preset 3 (极致) uses UE 5.9's 60fps High Lumen/Reflection/Shadow
    # base (2) rather than 30fps-console Epic (3) to avoid 4x ScreenProbe & 8x VolumetricFog spikes.
    "sg.GlobalIlluminationQuality":        (0,    0,    0,    2),
    "sg.ShadowQuality":                    (1,    2,    2,    2),
    "sg.PostProcessQuality":               (0,    1,    1,    2),
    "sg.ReflectionQuality":                (0,    1,    1,    2),
    "sg.EffectsQuality":                   (0,    1,    1,    2),
    "sg.AntiAliasingQuality":              (1,    2,    2,    3),
    "sg.ShadingQuality":                   (0,    1,    1,    2),
    "sg.TextureQuality":                   (0,    1,    2,    3),
    "sg.ViewDistanceQuality":              (0,    1,    2,    3),
    "sg.FoliageQuality":                   (0,    0,    1,    2),
    "r.ScreenPercentage":                  (50,   65,   75,   100),
    "r.Streaming.PoolSize":                (768,  1200, 1800, 2400),
    "r.Streaming.MaxTempMemoryAllowed":    (64,   128,  192,  256),
    "r.MaxAnisotropy":                     (2,    4,    8,    16),
    "r.AmbientOcclusionLevels":            (0,    1,    2,    3),
    "r.LightMaxDrawDistanceScale":         (0.65, 0.85, 1.0,  1.0),
    "r.Lumen.DiffuseIndirect.Allow":       (0,    0,    0,    1),
    "r.Lumen.Reflections.Allow":           (0,    0,    0,    1),
    "r.Lumen.Reflections.DownsampleFactor": (2,   2,    2,    2),
    "r.SSR.Quality":                       (0,    0,    0,    3),
    "r.VolumetricFog":                     (0,    0,    0,    1),
    "r.VolumetricFog.GridPixelSize":       (16,   16,   16,   12),
    "r.VolumetricFog.GridSizeZ":           (64,   64,   64,   96),
    "r.BloomQuality":                      (1,    2,    2,    5),
    "r.ShadowQuality":                     (1,    2,    3,    5),
    "r.DistanceFieldShadowing":            (0,    0,    0,    1),
    "r.ContactShadows":                    (0,    0,    0,    1),
    "r.Shadow.Virtual.MaxPhysicalPages":   (512,  1280, 2048, 2560),
    "r.Shadow.Virtual.ResolutionLodBiasLocal": (4, 2, 2, 0),
    # Match or soften moving-light VSM LOD bias so swinging the player flashlight never
    # demands 4x higher VSM resolution than static lamps during fast camera turns.
    "r.Shadow.Virtual.ResolutionLodBiasLocalMoving": (4, 2.5, 2, 1),
    "r.Shadow.Virtual.SMRT.AdaptiveRayCount": (1, 1, 1, 1),
    "r.Shadow.Virtual.SMRT.RayCountLocal": (0,    0,    1,    4),
    "r.Shadow.Virtual.SMRT.SamplesPerRayLocal": (1, 2, 2, 3),
    "r.Shadow.Virtual.DynamicRes.MaxResolutionLodBias": (2.0, 2.0, 1.5, 1.5),
    "r.Shadow.Virtual.OnePassProjection.MaxLightsPerPixel": (16, 16, 16, 16),
    "r.Nanite.MaxPixelsPerEdge":           (3.0,  1.5,  1.25, 1.0),
    "r.Tonemapper.Sharpen":                (0.55, 0.4,  0.4,  0.15),
    # Spatial AA avoids accumulating a second silhouette on the hand-held prop.
    "r.AntiAliasingMethod":                (1,    1,    1,    1),
}

COMMON = (
    "r.MotionBlurQuality 0",
    "r.DepthOfFieldQuality 0",
    "r.LensFlareQuality 0",
    "r.SceneColorFringeQuality 0",
    # VSM cache anti-churn baseline (100% aligned with DefaultEngine.ini): keep corridor lights
    # warm across quick horror head-turns and promote settled shadows to static cache quickly.
    "r.Shadow.Virtual.Cache 1",
    "r.Shadow.Virtual.Cache.InvalidateUseHZB 1",
    "r.Shadow.Virtual.Cache.CPUCullInvalidationsOutsideLightRadius 1",
    "r.Shadow.Virtual.Cache.MaxLightAgeSinceLastRequest 30",
    "r.Shadow.Virtual.Cache.FramesStaticThreshold 30",
    "r.Shadow.Virtual.DynamicRes.MaxPagePoolLoadFactor 0.85",
)


def commands(index):
    return tuple(f"{key} {values[index]}" for key, values in LEVELS.items())

