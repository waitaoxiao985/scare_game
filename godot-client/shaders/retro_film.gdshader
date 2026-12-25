shader_type canvas_item;

uniform sampler2D screen_texture : hint_screen_texture, filter_nearest;
uniform bool pixel_mode = false;
uniform float grain_strength = 0.032;
uniform float vignette_strength = 0.34;
uniform float color_levels = 18.0;
uniform float dither_strength = 0.65;
uniform float red_panic = 0.0;
uniform float yinyang_tint = 0.0;
uniform float darkness_vignette = 0.0;
uniform float flash_white = 0.0;

float bayer4x4(vec2 p) {
	vec2 f = mod(floor(p), 4.0);
	int idx = int(f.y) * 4 + int(f.x);
	float m[16] = float[16](
		0.0,  8.0,  2.0, 10.0,
		12.0, 4.0, 14.0,  6.0,
		3.0, 11.0,  1.0,  9.0,
		15.0, 7.0, 13.0,  5.0
	);
	return (m[idx] / 16.0) - 0.5;
}

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

void fragment() {
	vec2 uv = SCREEN_UV;
	vec2 res = vec2(1.0) / SCREEN_PIXEL_SIZE;

	vec2 sample_uv = uv;
	if (pixel_mode) {
		vec2 target_res = vec2(960.0, 540.0);
		sample_uv = (floor(uv * target_res) + 0.5) / target_res;
	}

	vec3 col = texture(screen_texture, sample_uv).rgb;

	// Subtle chromatic edge fringing under panic or pixel mode
	float fringe = (pixel_mode ? 0.0012 : 0.0005) + red_panic * 0.003 + flash_white * 0.0025;
	vec2 dir = uv - vec2(0.5);
	float dist2 = dot(dir, dir);
	col.r = texture(screen_texture, sample_uv + dir * fringe * dist2).r;
	col.b = texture(screen_texture, sample_uv - dir * fringe * dist2).b;

	// Optional 540p Buckshot-Roulette retro quantization + 4x4 Bayer dithering
	if (pixel_mode) {
		vec2 px = floor(uv * vec2(960.0, 540.0));
		float d = bayer4x4(px) * dither_strength / color_levels;
		col = floor(clamp(col + vec3(d), 0.0, 1.0) * color_levels + 0.5) / color_levels;
		// Subtle horizontal CRT scanline
		float scan = 1.0 - 0.055 * (0.5 + 0.5 * sin(uv.y * 540.0 * 3.14159));
		col *= scan;
	} else {
		// Paranormal HK / Home Sweet Home cinematic Forward+ filmic grading:
		// 1) Gentle S-curve contrast without crushing mid-dark detail into mud
		vec3 s_curve = col * col * (3.0 - 2.0 * col);
		col = mix(col, s_curve, 0.09);

		// 2) Split-toning: eerie cool teal-blue shadows (lum < 0.25) + aged warm tungsten highlights (lum > 0.65)
		float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
		float toe_protect = smoothstep(0.004, 0.030, lum);
		float sh_w = (1.0 - smoothstep(0.03, 0.25, lum)) * toe_protect;
		float hi_w = smoothstep(0.60, 0.94, lum);

		// Shadow split-tone (cool cyan-jade tint + tiny shadow depth)
		vec3 cool_shadow = col * vec3(0.84, 1.01, 1.09) + vec3(0.0, 0.0028, 0.0048);
		col = mix(col, cool_shadow, sh_w * 0.42);

		// Highlight split-tone (warm tungsten filament rolloff)
		vec3 warm_hi = col * vec3(1.06, 1.005, 0.90);
		col = mix(col, warm_hi, hi_w * 0.36);
	}

	// Yin-yang eye cyan spectral grade
	if (yinyang_tint > 0.001) {
		vec3 yy = vec3(col.r * 0.72, col.g * 1.12 + 0.04, col.b * 1.2 + 0.06);
		col = mix(col, yy, yinyang_tint * 0.65);
	}

	// Analog film grain (fine organic grain in Forward+, chunkier in 540p retro mode)
	float dark_clamped = clamp(darkness_vignette, 0.0, 1.0);
	float grain_lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
	float grain_weight = pixel_mode ? 1.0 : mix(0.45, 0.82, smoothstep(0.015, 0.28, grain_lum));
	float g_amp = grain_strength * grain_weight * (1.0 + dark_clamped * 0.45);
	vec2 grain_coord = pixel_mode ? floor(uv * res * 0.5) : floor(uv * res);
	float g = (hash12(grain_coord + vec2(fract(TIME * 17.3) * 100.0, fract(TIME * 7.1) * 53.0)) - 0.5) * g_amp;
	col += vec3(g);

	// Soft dark cinematic vignette + claustrophobic darkness vignette + panic crimson pulse
	float vig = smoothstep(0.28, 0.95, length(dir * vec2(1.18, 1.0)));
	col *= 1.0 - vig * vignette_strength;

	if (dark_clamped > 0.001) {
		float breathe = 0.94 + 0.06 * sin(TIME * 2.4);
		float tight_vig = smoothstep(0.14, 0.74, length(dir * vec2(1.14, 1.0)));
		col *= 1.0 - tight_vig * dark_clamped * 0.80 * breathe;
		col *= 1.0 - dark_clamped * 0.12;
	}

	if (red_panic > 0.001) {
		float pulse = 0.72 + 0.28 * sin(TIME * 6.0);
		col = mix(col, vec3(0.42, 0.03, 0.04), vig * red_panic * 0.55 * pulse);
	}

	// Warm white stomp / jumpscare impact flash
	if (flash_white > 0.001) {
		float fw = clamp(flash_white, 0.0, 1.0);
		col = mix(col, vec3(0.98, 0.94, 0.86), fw * 0.82);
	}

	COLOR = vec4(clamp(col, 0.0, 1.0), 1.0);
}
