// Follows the light of a scene: the sun, its lamps and the air or water between. The scene gives scene(), sky() and its materials.
#ifndef PRECISION
#define PRECISION .00022f
#endif
V3 normal_at(V3 p, float e) { V2 k = (V2)(1, -1); return normalize(k.xyy * scene(p + k.xyy * e).distance + k.yyx * scene(p + k.yyx * e).distance + k.yxy * scene(p + k.yxy * e).distance + k.xxx * scene(p + k.xxx * e).distance); }
float follow(V3 from, V3 d, float far, int steps, int *material) {
    float t = 0;
    for (int i = 0; i < steps && t < far; i++) { Hit hit = scene(from + d * t); if (hit.distance < PRECISION * t + .0012f) { *material = hit.material; return t; } t += hit.distance; }
    return -1;
}
V3 scattered(V3 n, uint *s) { float z = chance(s) * 2 - 1, a = 6.2831853f * chance(s), r = sqrt(max(0.f, 1 - z * z)); return normalize(n + .999f * (V3)(r * cos(a), r * sin(a), z)); }
kernel void render(global float4 *picture, int width, int pass, int height) {
    int column = get_global_id(0), row = get_global_id(1), material = 0;
    uint state = (uint)(column + row * width) * 9781u + pass * 6271u + 17u; next_random(&state); state ^= (uint)pass * 2654435769u; next_random(&state);
    V2 at = ((V2)(column + chance(&state), row + chance(&state)) - (V2)(width, height) * .5f) / width;
    V3 forward = normalize(LOOK_AT - CAMERA), right = normalize(cross((V3)(0, 1, 0), forward)), up = cross(forward, right);
    V3 from = CAMERA, direction = normalize(forward * FOCAL + right * at.x - up * at.y), first = direction, sun = normalize(SUN);
    float light = 0, share = 1, depth = -1;
    for (int bounce = 0; bounce < 3; bounce++) {
        float t = follow(from, direction, bounce ? 40.f : FAR, bounce ? 110 : 460, &material);
        if (t < 0) { light += share * sky(direction, bounce); break; }
        if (bounce == 0) depth = t;
        V3 p = from + direction * t, normal = normal_at(p, .003f + .0003f * t);
        float own = glow_of(material, p); if (own > 0) { light += share * own; break; }
        share *= brightness_of(material, p, normal);
        int ignored;
        V3 to_sun = normalize(sun + SUN_SIZE * scattered(sun, &state)); float facing = dot(normal, to_sun);
        if (facing > 0 && follow(p + normal * .02f, to_sun, 60.f, 130, &ignored) < 0) light += share * facing * SUN_POWER * sun_at(p);
#ifdef LAMPS
        { int i = min((int)(chance(&state) * LAMPS), LAMPS - 1); V3 way = LIGHTS[i].xyz + .12f * scattered((V3)(0, 1, 0), &state) - p; float far = length(way); way /= far; facing = dot(normal, way);
          if (facing > 0 && follow(p + normal * .02f, way, far - .2f, 110, &ignored) < 0) light += share * facing * LIGHTS[i].w * LAMPS / max(far * far, bounce ? 30.f : .6f) * lamp_share(p); }
#endif
        from = p + normal * .02f; direction = scattered(normal, &state);
    }
    light = through_air(light, CAMERA, first, depth, &state);
    picture[column + row * width] += (float4)(light, light, light, 1);
}
