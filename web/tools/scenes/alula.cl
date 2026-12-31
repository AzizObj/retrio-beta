// Qasr al-Farid in AlUla, at night: one tomb cut in one rock, under the Milky Way.
enum { SAND, ROCK, CUT, DARK };
#define CAMERA (V3)(-1.5f, 2.2f, -44.f)
#define LOOK_AT (V3)(1.0f, 9.6f, 0.f)
#define FOCAL 1.10f
#define FAR 420.f
#define SUN (V3)(-.75f, .62f, -.50f)
#define SUN_SIZE .02f
#ifndef SUN_POWER
#define SUN_POWER .62f
#endif
#define LAMPS 5
#ifndef POWER
#define POWER 58.f
#endif
#define TOMB (V3)(8.4f, 0.f, 0.f)
constant float4 LIGHTS[LAMPS] = { {.6f,.7f,-10.f,POWER},{4.6f,.7f,-11.f,POWER},{8.8f,.7f,-11.5f,POWER},{13.f,.7f,-11.f,POWER},{17.f,.7f,-10.f,POWER} };

// How far the carving comes out of the wall at a place on it.
float carving(V2 p, float *hole) {
    float x = fabs(p.x), y = p.y, out = 0;
    float columns = min(fabs(x - 6.15f), fabs(x - 2.35f));
    float finished = smoothstep(1.2f, 5.f, y + .8f * noise((V3)(p.x * .8f, y * .5f, 2.f)));
    if (y < 12.4f) {
        float head = clamp((y - 11.3f) / 1.1f, 0.f, 1.f), half_width = .60f + .42f * head * head;
        if (columns < half_width) out = .42f + .12f * head;
        if (y > 11.0f && y < 11.2f && columns < .70f) out = .52f;
    } else if (y < 13.f) out = .50f;
    else if (y < 13.3f) out = .72f;
    else if (y < 14.7f) out = .34f;
    else if (y < 14.9f) out = .50f;
    else if (y < 15.9f) { float c = (y - 14.9f); out = .42f + .72f * (1 - sqrt(max(0.f, 1 - c * c))); }
    else if (y < 16.3f) out = 1.16f;
    else { float step = floor((x - .75f) / 1.18f); out = x > .75f && y < 16.3f + .62f * (step + 1) ? .95f : -.05f + .9f * (rough((V3)(p.x * .6f, y * .6f, 7.f)) - .45f); }
    // The door, with its own small columns and a gable.
    float frame = max(fabs(x - 1.18f) - .20f, y - 6.2f);
    if (frame < 0) out = .34f;
    if (x < 1.65f && y >= 6.2f && y < 6.75f) out = .42f + (y > 6.55f ? .12f : 0.f);
    if (triangle((V2)(p.x, y - 6.75f), 1.75f) < 0 && y < 9.f) out = triangle((V2)(p.x, y - 6.93f), 1.30f) < 0 ? .18f : .46f;
    out *= finished;
    out += (1 - finished) * (.55f + .9f * rough((V3)(p.x * .7f, y * .7f, 4.f)));
    *hole = max(fabs(p.x) - .88f, fabs(y - 3.4f) - 2.7f);
    return out;
}
float strata(V3 p) {
    float y = p.y + 1.2f * noise(p * (V3)(.11f, .0f, .11f) + 4.f);
    return (noise((V3)(p.x * .06f, y * 1.1f, p.z * .06f)) - .5f) * .55f + (noise((V3)(p.x * .15f, y * 3.4f, p.z * .15f)) - .5f) * .16f;
}
float boulder(V3 p, V3 h, float r) {
    float far = box(p, h + r) ; if (far > 4.f) return far - 2.f;
    float d = box(p, h) - r;
    d += (noise(p * .22f) - .5f) * 2.6f + (rough(p * .7f + 9.f) - .45f) * 1.1f + strata(p);
    // Wind holes.
    float holes = noise(p * (V3)(.8f, 1.3f, .8f) + 20.f); d += .5f * smoothstep(.70f, .90f, holes);
    return d * .55f;
}
Hit tomb(V3 point) {
    Hit hit = { 1e3f, ROCK };
    V3 p = turned(point - TOMB, .12f);
    float d = boulder(p - (V3)(0, 8.6f, 6.6f), (V3)(5.4f, 7.2f, 4.0f), 4.4f);
    if (p.z > 4.f || fabs(p.x) > 10.f || p.z < -5.f || p.y > 24.f) { hit.distance = d; return hit; }
    // The niche, and the wall inside it.
    float niche = max(rectangle((V2)(p.x, p.y - 9.2f + .25f * noise((V3)(p.x * 1.3f, 0, 1))), (V2)(7.1f, 10.8f)), p.z);
    float hole, out = carving(p.xy, &hole);
    d = max(max(d, -niche), -max(hole, p.z - 2.2f));
    float wall = (-p.z - out) * .45f + (rough(p * 2.4f) - .45f) * .05f + strata(p) * .10f;
    wall = max(wall, max(fabs(p.x) - 7.3f, p.y - 19.4f));
    wall = max(wall, -max(hole, p.z - 2.2f));
    hit.distance = d;
    return nearer(hit, wall, p.z > .12f && hole < .1f ? DARK : CUT);
}
constant float8 HILLS[] = {
    { -34.f, 60.f, 9.f, 7.f, 8.f, 3.f, .3f, 0 }, { -58.f, 95.f, 16.f, 15.f, 10.f, 4.f, .1f, 0 }, { -24.f, 130.f, 14.f, 10.f, 10.f, 4.f, .7f, 0 }, { -95.f, 170.f, 30.f, 26.f, 14.f, 5.f, .2f, 0 },
    { 36.f, 70.f, 8.f, 12.f, 8.f, 3.f, .4f, 0 }, { 62.f, 110.f, 18.f, 20.f, 12.f, 4.f, .1f, 0 }, { 10.f, 190.f, 40.f, 14.f, 12.f, 5.f, .1f, 0 }, { -44.f, 230.f, 30.f, 24.f, 14.f, 5.f, .5f, 0 }, { 110.f, 190.f, 34.f, 32.f, 14.f, 5.f, .2f, 0 },
};
float ground(V3 p) { return .9f * (noise((V3)(p.x * .06f, 0, p.z * .06f)) - .5f) + .10f * noise((V3)(p.x * .6f, 3, p.z * .6f)) + .012f * sin((p.z * 1.5f + p.x * .6f + noise((V3)(p.x * .5f, 9, p.z * .5f)) * 3.f) * 6.f); }
Hit scene(V3 p) {
    Hit hit = { (p.y - ground(p)) * .8f, SAND };
    Hit t = tomb(p); hit = nearer(hit, t.distance, t.material);
    if (p.z > 20.f || p.x < -14.f || p.x > 22.f) for (int i = 0; i < 9; i++) { float8 h = HILLS[i]; hit = nearer(hit, boulder(turned(p - (V3)(h.s0, h.s3 * .5f - 1.f, h.s1), h.s6), (V3)(h.s2 - h.s5, h.s3 * .5f, h.s4 - h.s5), h.s5), ROCK); }
    else hit.distance = min(hit.distance, 24.f);
    return hit;
}
float stars(V3 d, float size, float power, int layer) {
    V2 at = d.xy / (fabs(d.z) + .35f) * size, cell = floor(at); float light = 0;
    int x = cell.x, y = cell.y; V2 place = (V2)(hash(x, y, layer), hash(x, y, layer + 1)) * .8f + .1f; float luck = hash(x, y, layer + 2);
    float radius = (.030f + .075f * pow(luck, 12.f)); return pow(luck, power) * smoothstep(radius, radius * .4f, length(at - cell - place)) * 1.5f;
}
float sky(V3 d, int bounce) {
    float y = max(d.y, 0.f); V3 across = normalize((V3)(.80f, .56f, .10f));
    float off = dot(d, across) - .20f + .05f * (rough(d * 3.f) - .45f), cloud = rough(d * 8.f + 3.f), fine = rough(d * 17.f);
    float band = exp(-off * off / .010f), core = exp(-off * off / .0030f), lane = smoothstep(.42f, .70f, rough(d * 9.f + 11.f) + .45f * exp(-(off - .015f) * (off - .015f) / .0007f) - .12f);
    float clumps = smoothstep(.30f, .80f, cloud);
    float way = (band * (.10f + .10f * fine) + core * (.18f + .45f * clumps) * (.55f + fine)) * (1 - .88f * lane);
    float light = .055f + .13f * exp(-y * 5.f) + way * .80f;
    if (bounce) return light * .8f;
    return light + (stars(d, 95.f, 5.f, 1) + stars(d, 150.f, 7.f, 5) * .8f + stars(d, 240.f, 5.f, 9) * (.20f + 1.4f * band) + (stars(d, 420.f, 3.f, 13) * 1.4f + stars(d, 700.f, 2.f, 17) * 1.2f) * (band * .5f + core) * (1 - .8f * lane)) * smoothstep(.0f, .12f, d.y);
}
float brightness_of(int m, V3 p, V3 n) { return m == SAND ? .40f : m == DARK ? .04f : m == CUT ? .40f + .22f * rough(p * 3.f) : .26f + .34f * rough(p * (V3)(.5f, 2.4f, .5f)); }
float glow_of(int m, V3 p) { return 0; }
float lamp_share(V3 p) { return smoothstep(.35f, 1.5f, p.y); }
float sun_at(V3 p) { return 1; }
float through_air(float light, V3 from, V3 d, float depth, uint *s) { return depth > 0 ? mix(light, .15f, 1 - exp(-max(depth - 50.f, 0.f) / 190.f)) : light; }
