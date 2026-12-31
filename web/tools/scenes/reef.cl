// A reef in the Red Sea: the sun comes through the surface, over a wall of coral, and a manta glides by.
enum { SEABED, CORAL, PALE, FISH, MANTA, TURTLE };
#define CAMERA (V3)(0.f, 0.f, -9.f)
#define LOOK_AT (V3)(1.2f, 2.5f, 12.f)
#define FOCAL .92f
#define FAR 60.f
#define PRECISION .0005f
#define SUN (V3)(.30f, 1.f, .42f)
#define SUN_SIZE .02f
#ifndef SUN_POWER
#define SUN_POWER 5.2f
#endif
#define SURFACE 11.f
#define LAMPS 3
constant float4 LIGHTS[LAMPS] = { { 2.f, 1.2f, -5.5f, 15.f }, { 6.f, 3.6f, 1.f, 16.f }, { -3.5f, -.6f, -3.f, 7.f } };

float bed(V2 p) {
    float wall = 8.8f * smoothstep(2.5f, 11.5f, p.x + 2.4f * (noise((V3)(p.y * .22f, 1, 0)) - .5f) + .10f * p.y);
    float left = 3.6f * smoothstep(-5.f, -12.f, p.x + 2.f * noise((V3)(p.y * .3f, 5, 0)));
    return -4.6f + wall + left + 2.2f * (noise((V3)(p.x * .30f, 2, p.y * .30f)) - .5f) + .8f * (noise((V3)(p.x * .9f, 4, p.y * .9f)) - .5f);
}
// One coral in every cell of a grid on the rock.
Hit corals(V3 p, float size, int layer) {
    Hit hit = { 1e3f, CORAL }; V2 cell = floor(p.xz / size);
    for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) {
        int x = (int)cell.x + i, z = (int)cell.y + j; float luck = hash(x, layer, z), kind = hash(x, layer + 7, z), big = .55f + .65f * hash(x, layer + 3, z);
        if (luck > .80f) continue;
        V2 at = ((V2)(x, z) + .5f + .55f * ((V2)(hash(x, layer + 1, z), hash(x, layer + 2, z)) - .5f)) * size;
        V3 q = (p - (V3)(at.x, bed(at) - .05f * size, at.y)) / (size * big); float d = length(q - (V3)(0, .4f, 0)) - .85f; int m = CORAL;
        if (d < .25f) {
            q = turned(q, luck * 40.f);
            if (kind < .30f) {          // A table on a stem.
                float r = length(q.xz), edge = .50f + .05f * sin(atan2(q.z, q.x) * 7.f + luck * 9.f); q.y -= .10f * q.x;
                d = max(fabs(q.y - .52f - .10f * r) - .030f - .018f * noise(q * 22.f), r - edge); d = min(d, max(r - .10f - .25f * max(q.y - .25f, 0.f), fabs(q.y - .25f) - .28f));
            } else if (kind < .52f) {   // A brain.
                float n = noise(q * 9.f) * 14.f; d = length((q - (V3)(0, .05f, 0)) * (V3)(1, 1.5f, 1)) - .50f + .010f * fabs(sin(n * 3.f)); m = PALE;
            } else {                    // A bush of branches.
                d = 1e3f;
                float thin = .008f + .024f * clamp(1 - q.y * 1.2f, 0.f, 1.f);
                for (int k = 0; k < 22; k++) { float a = k * 2.4f + luck * 6.f, out = .10f + .50f * (k / 21.f), h = .88f - .40f * (k / 21.f) + .12f * hash(k, x, z); V3 foot = (V3)(cos(a) * out * .30f, .0f, sin(a) * out * .30f), top = (V3)(cos(a) * out, h, sin(a) * out), mid = mix(foot, top, .5f);
                    V3 side = mid + (V3)(cos(a + 1.1f) * .7f, 1.f, sin(a + 1.1f) * .7f) * (.18f + .08f * hash(k, z, x)); d = min(d, min(capsule(q, foot, top, thin), capsule(q, mid, side, thin * .8f))); }
                m = PALE;
            }
            d *= .62f;
        }
        hit = nearer(hit, d * size * big, m);
    }
    return hit;
}
// A school swims in the shape of a bow.
float school(V3 p, V3 heart, V3 reach, float size, float turn, int seed) {
    V3 q = turned(p - heart, turn); q.y += .12f * q.x * q.x / reach.x * 1.4f;
    float out = (length(q / reach) - 1.f) * min(reach.x, min(reach.y, reach.z)); if (out > size * 2.f) return out - size;
    V3 space = size * (V3)(3.0f, 1.7f, 1.9f), cell = floor(q / space), in = q - (cell + .5f) * space; int x = cell.x, y = cell.y, z = cell.z;
    float edge = min(space.x * .5f - fabs(in.x), min(space.y * .5f - fabs(in.y), space.z * .5f - fabs(in.z))) + size * .22f;
    if (hash(x + seed, y, z) > .62f || length((cell + .5f) * space / reach) > .95f) return edge;
    in -= ((V3)(hash(x, y + seed, z), hash(x, y, z + seed), hash(x + 9, y, z)) - .5f) * size * (V3)(.8f, .5f, .6f); in /= size; in.z += .05f * sin(in.x * 5.f + x);
    float body = (length(in / (V3)(.50f, .21f, .085f)) - 1.f) * .085f; V2 t = (V2)(in.x + .42f, in.y); float tail = max(max(fabs(in.z) - .012f, fabs(t.y) - .04f + t.x * .9f), max(t.x, -t.x - .26f)); tail = max(tail, -(fabs(t.y) * 1.0f - t.x * -.1f + .18f + t.x) * 0.f - 1.f);
    return min(edge, min(body, tail) * size * .8f);
}
float manta(V3 p) {
    V3 q = p - (V3)(-2.9f, 5.1f, 9.5f); q = turned(q, .55f); float a = -.28f; q = (V3)(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a), q.z); float b = .35f; q = (V3)(q.x, q.y * cos(b) - q.z * sin(b), q.y * sin(b) + q.z * cos(b)); q /= 1.25f;
    float far = length(q) - 2.6f; if (far > .8f) return far;
    float x = fabs(q.x), wing = x / 1.95f; float lead = .72f - .55f * wing * wing - .18f * wing, trail = -.62f + .30f * wing + .10f * sin(wing * 5.f);
    float plan = max(max(q.z - lead, trail - q.z) , x - 1.95f) ; float rise = .34f * wing * wing * 1.6f - .10f * wing;
    float thick = .17f * exp(-x * x * 2.2f) * (1 - .5f * fabs(q.z)) + .030f * (1 - wing) + .006f; float d = max(fabs(q.y - rise) - thick, plan) * .6f;
    d = min(d, capsule((V3)(x, q.y, q.z), (V3)(.22f, .0f, .60f), (V3)(.30f, -.05f, .95f), .05f)); return min(d, capsule(q, (V3)(0, 0, -.6f), (V3)(.15f, .12f, -2.4f), .016f)) * 1.25f;
}
Hit scene(V3 p) {
    float rock = (p.y - bed(p.xz)) ; Hit hit = { (rock - .35f * rough(p * 1.7f)) * .50f, SEABED };
    if (rock < 3.2f) { Hit c = corals(p, 2.5f, 11); hit = nearer(hit, c.distance * .8f, c.material); c = corals(p, 1.05f, 47); hit = nearer(hit, c.distance * .8f, c.material); } else hit.distance = min(hit.distance, (rock - 2.5f) * .6f);
    hit = nearer(hit, school(p, (V3)(4.2f, 5.2f, 8.f), (V3)(4.2f, 1.3f, 2.0f), .34f, .25f, 3), FISH);
    hit = nearer(hit, school(p, (V3)(-.6f, -.9f, 3.4f), (V3)(2.6f, .9f, 1.2f), .19f, -.35f, 17), FISH);
    return nearer(hit, manta(p), MANTA);
}
// The moving net of light that waves make.
float net(V2 p) { float a = fabs(noise((V3)(p.x, p.y, 3.f)) - .5f), b = fabs(noise((V3)(p.x * 1.9f + 4.f, p.y * 1.9f, 8.f)) - .5f); return exp(-a * 15.f) * .7f + exp(-b * 13.f) * .4f; }
float beam(V3 p) { V3 s = normalize(SUN); V2 top = p.xz + s.xz / s.y * (SURFACE - p.y); return net(top * .42f); }
float sun_at(V3 p) { return (.30f + 1.6f * beam(p)) * exp(-(SURFACE - p.y) * .035f); }
float water(V3 d) { float up = max(d.y, 0.f), glow = max(0.f, dot(d, normalize((V3)(.20f, .62f, .75f)))); return .060f + .10f * up + .26f * pow(glow, 5.f) + .60f * pow(glow, 26.f); }
float sky(V3 d, int bounce) {
    float light = water(d); if (bounce || d.y < .05f) return light;
    V3 at = CAMERA + d * ((SURFACE - CAMERA.y) / d.y); float seen = exp(-length(at - CAMERA) * .040f);
    return light * (1 - seen * .5f) + seen * water(d) * 2.2f * (.35f + net(at.xz * (V2)(.95f, .62f)) * 1.4f);
}
float brightness_of(int m, V3 p, V3 n) { return m == SEABED ? .30f + .25f * rough(p * 3.f) : m == PALE ? .62f : m == FISH ? (n.y > .35f ? .35f : .85f) : m == MANTA ? (n.y > .0f ? .10f : .34f) : .42f + .2f * rough(p * 5.f); }
float glow_of(int m, V3 p) { return 0; }
float lamp_share(V3 p) { return 1; }
float through_air(float light, V3 from, V3 d, float depth, uint *s) {
    float end = depth < 0 ? min(34.f, d.y > 0 ? (SURFACE - from.y) / d.y : 34.f) : depth, rays = 0;
    for (int i = 0; i < 14; i++) { float t = (i + chance(s)) / 14.f * end; V3 p = from + d * t; float b = beam(p); int m; rays += exp(-t * .06f) * exp(-(SURFACE - p.y) * .09f) * (b * b * 1.8f); }
    rays *= end / 14.f * .105f * (.25f + 1.6f * pow(max(0.f, dot(d, normalize((V3)(.20f, .62f, .75f)))), 3.f));
    if (depth > 0) light = mix(water(d), light, exp(-depth * .052f));
    return light + rays;
}
