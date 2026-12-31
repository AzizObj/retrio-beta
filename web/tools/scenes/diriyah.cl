// The fortress of Diriyah at sunset, drawn with real light on the graphics card. A unit is about one metre.
//
// Everything is a distance: a function says how far a point is from the nearest wall, palm or dune.
// What makes it Najdi: mud walls that lean in, steps of white gypsum on the roofs (shurfat), a belt of triangles
// under them, groups of triangular openings (furjat), wooden water spouts, and the palms of Wadi Hanifa.

typedef float2 V2;
typedef float3 V3;

enum { SAND, MUD, PLASTER, WOOD, LAMP, LEAF, TRUNK };

typedef struct { float distance; int material; } Hit;

Hit nearer(Hit hit, float distance, int material) {
    if (distance < hit.distance) { hit.distance = distance; hit.material = material; }
    return hit;
}

// ---------------------------------------------------------------- chance and noise

uint next_random(uint *state) {
    uint x = *state;
    *state = x * 747796405u + 2891336453u;
    uint word = ((x >> ((x >> 28) + 4)) ^ x) * 277803737u;
    return (word >> 22) ^ word;
}

float chance(uint *state) { return (next_random(state) >> 8) * (1.f / 16777216.f); }

float hash(int x, int y, int z) {
    uint n = (uint)x * 374761393u + (uint)y * 668265263u + (uint)z * 2147483647u;
    n = (n ^ (n >> 13)) * 1274126177u;
    return ((n ^ (n >> 16)) & 0xffff) / 65535.f;
}

float noise(V3 p) {
    V3 cell = floor(p), f = p - cell;
    f = f * f * (3.f - 2.f * f);
    int x = cell.x, y = cell.y, z = cell.z;
    float near_side = mix(mix(hash(x, y, z), hash(x + 1, y, z), f.x), mix(hash(x, y + 1, z), hash(x + 1, y + 1, z), f.x), f.y);
    float far_side = mix(mix(hash(x, y, z + 1), hash(x + 1, y, z + 1), f.x), mix(hash(x, y + 1, z + 1), hash(x + 1, y + 1, z + 1), f.x), f.y);
    return mix(near_side, far_side, f.z);
}

// Noise in four sizes, about 0 to 0.94.
float rough(V3 p) { return noise(p) * .5f + noise(p * 2.1f + 3.f) * .25f + noise(p * 4.3f + 7.f) * .125f + noise(p * 9.1f) * .0625f; }

// ---------------------------------------------------------------- shapes

float rectangle(V2 p, V2 half_size) {
    V2 q = fabs(p) - half_size;
    return length(max(q, 0.f)) + min(max(q.x, q.y), 0.f);
}

// It stands on the line y = 0, and is as high as it is wide.
float triangle(V2 p, float half_width) { return max(dot((V2)(fabs(p.x) - half_width, p.y), (V2)(.8944f, .4472f)), -p.y); }

// The corner where two walls meet, worn round by the years.
float worn_corner(float a, float b, float size) {
    float h = max(size - fabs(a - b), 0.f) / size;
    return max(a, b) + h * h * size * .25f;
}

// Where p is inside the nearest of "count" places in a row around 0.
float in_row(float p, float spacing, float count) {
    float start = (count - 1) * .5f * spacing;
    return p + start - clamp(round((p + start) / spacing), 0.f, count - 1) * spacing;
}

// ---------------------------------------------------------------- buildings

enum { TOWER, HOUSE, PALACE, RAMPART };

typedef struct { float x, z, turn, half_width, half_depth, height; int style; } Building;

constant Building TOWN[] = {
    // The great tower and what stands around it.
    { 9.5f, 31.f, .10f, 3.1f, 3.1f, 14.5f, TOWER },
    { 3.2f, 33.f, .10f, 4.4f, 3.2f, 8.6f, HOUSE },
    { 16.8f, 33.5f, .10f, 5.2f, 3.6f, 9.6f, PALACE },
    { 20.5f, 29.f, -.06f, 2.3f, 2.3f, 11.8f, TOWER },
    { 27.5f, 32.f, -.06f, 5.2f, 3.4f, 7.4f, HOUSE },
    { -4.6f, 36.f, .16f, 4.6f, 3.2f, 6.6f, PALACE },
    { -11.f, 39.f, .16f, 2.3f, 2.3f, 10.4f, TOWER },
    { -17.5f, 40.f, .05f, 5.2f, 3.2f, 6.2f, HOUSE },
    { -26.f, 43.f, .05f, 4.6f, 3.2f, 7.6f, PALACE },
    { 33.f, 40.f, 0.f, 3.f, 3.f, 15.f, TOWER },
    // The walls in front.
    { 6.f, 24.2f, .10f, 9.5f, .45f, 3.1f, RAMPART },
    { 22.f, 23.6f, -.04f, 7.4f, .45f, 3.4f, RAMPART },
    { -13.f, 31.f, .14f, 9.5f, .45f, 2.8f, RAMPART },
    // The town climbs the hill behind, and fades in the dust.
    { 1.f, 52.f, .2f, 6.f, 4.f, 12.2f, HOUSE },
    { -9.f, 56.f, -.1f, 5.f, 4.f, 11.f, PALACE },
    { -20.f, 60.f, .1f, 2.8f, 2.8f, 15.5f, TOWER },
    { -31.f, 62.f, .1f, 7.f, 4.f, 11.5f, HOUSE },
    { 15.f, 54.f, 0.f, 4.f, 4.f, 15.2f, PALACE },
    { 25.f, 58.f, -.1f, 6.f, 4.f, 14.f, HOUSE },
    { 40.f, 60.f, -.1f, 7.f, 4.f, 13.f, PALACE },
    { -42.f, 58.f, .1f, 3.f, 3.f, 14.f, TOWER },
};
#define BUILDINGS (sizeof(TOWN) / sizeof(TOWN[0]))

// "along" goes over the wall from its middle, "half_length" is how far the wall goes there.
float openings(int style, float along, float y, float height, float half_length) {
    if (style == TOWER) {
        // Three, two and one, and a pair further down.
        float d = triangle((V2)(in_row(along, .98f, 2.f), y - height * .33f), .22f);
        for (int row = 0; row < 3; row++) d = min(d, triangle((V2)(in_row(along, .98f, 3.f - row), y - height * .60f - row * 1.02f), .26f));
        return d;
    }
    float spacing = style == HOUSE ? 1.25f : .95f, size = style == HOUSE ? .27f : .22f;
    float count = floor((half_length * 2 - 1.6f) / spacing);
    float d = triangle((V2)(in_row(along, spacing, count), y - height * .66f), size);
    return style == PALACE ? min(d, triangle((V2)(in_row(along, spacing, count - 1), y - height * .66f - .72f), size)) : d;
}

// Three steps that get smaller. The ones at the corners are higher.
float roof_steps(float along, float y, float wall, float half_length, int style, bool *is_white) {
    float count = max(2.f, floor(half_length * 2 / (style == RAMPART ? 1.15f : 1.f))), spacing = half_length * 2 / count;
    float place = clamp(floor((along + half_length) / spacing), 0.f, count - 1);
    float size = style != RAMPART && (place < .5f || place > count - 1.5f) ? 1.45f : 1.f;
    float x = along + half_length - (place + .5f) * spacing;
    float d = rectangle((V2)(x, y - .14f * size), (V2)(.40f, .14f * size));
    d = min(d, rectangle((V2)(x, y - .30f * size), (V2)(.27f, .30f * size)));
    d = min(d, rectangle((V2)(x, y - .47f * size), (V2)(.13f, .47f * size)));
    *is_white = y > .26f * size;
    return max(d - .02f, fabs(wall + .17f) - .15f);
}

Hit building(V3 point, constant Building *b) {
    Hit hit = { 1e3f, MUD };
    float c = cos(b->turn), s = sin(b->turn), x = point.x - b->x, z = point.z - b->z, y = point.y, height = b->height;
    V3 p = (V3)(c * x + s * z, y, c * z - s * x);
    float outside = length(max((V3)(fabs(p.x) - b->half_width, y - height - 1.6f, fabs(p.z) - b->half_depth), 0.f));
    if (outside > 2.2f) { hit.distance = outside - 1.2f; return hit; }

    float slope = b->style == TOWER ? .062f : b->style == RAMPART ? .02f : .04f;
    float front = fabs(p.z) - b->half_depth + slope * y, side = fabs(p.x) - b->half_width + slope * y;
    bool on_side = side > front;
    float along = on_side ? p.z : p.x, wall = max(side, front), half_length = on_side ? b->half_depth : b->half_width;

    // Mud put on by hand: wide waves, small marks, straw, and here and there the edge of a layer.
    float mud = (noise(point * (V3)(.5f, .9f, .5f)) - .5f) * .10f + (rough(point * (V3)(.9f, 1.3f, .9f) + 5.f) - .45f) * .05f + (noise(point * (V3)(2.f, 6.f, 2.f)) - .5f) * .022f;
    float layer = y * 1.25f + .55f * noise(point * (V3)(.45f, .2f, .45f));
    layer = fabs(layer - round(layer));
    mud += (noise(point * (V3)(17.f, 26.f, 17.f)) - .5f) * .011f;
    mud += .02f * smoothstep(.22f, 0.f, layer) * smoothstep(.35f, .7f, noise(point * (V3)(.6f, 1.7f, .6f) + 9.f));
    hit.distance = worn_corner(worn_corner(side, front, .16f), y - height, .10f) + mud;

    for (int i = 0; i < 2; i++) {
        bool is_white;
        float size = i ? b->half_depth : b->half_width;
        float steps = roof_steps(i ? p.z : p.x, y - height, i ? side : front, size - slope * height, b->style, &is_white) + mud * .4f;
        hit = nearer(hit, steps, is_white ? PLASTER : MUD);
    }
    if (b->style == RAMPART) { hit.distance *= .8f; return hit; }

    float hole = openings(b->style, along, y, height, half_length - slope * y);
    hit.distance = max(hit.distance, -max(hole, -(wall + .75f)));
    if (wall < -.62f && hole < .05f) hit.material = LAMP;

    float belt = triangle((V2)(in_row(along, .46f, floor((half_length - slope * height) * 2 / .46f)), y - height + .72f), .19f);
    hit = nearer(hit, max(belt, fabs(wall + .02f) - .075f), PLASTER);
    hit = nearer(hit, max(fabs(y - height + .80f) - .045f, fabs(wall + .07f) - .13f), PLASTER);

    if (!on_side) {
        float spacing = b->style == TOWER ? 2.3f : 3.1f, count = max(1.f, floor(half_length * 2 / spacing));
        float spout = length((V2)(in_row(along, spacing, count), y - height + 1.2f + .12f * wall)) - .085f;
        hit = nearer(hit, max(spout, fabs(wall - .2f) - .42f), WOOD);
    }
    hit.distance *= .8f;
    return hit;
}

// ---------------------------------------------------------------- palms

typedef struct { float x, z, height, turn; } Palm;

constant Palm GROVE[] = {
    { -1.5f, 19.5f, 7.2f, .4f }, { -4.6f, 21.f, 9.4f, 1.9f }, { -8.2f, 18.8f, 8.2f, 3.1f }, { -12.f, 21.5f, 10.f, 4.2f },
    { -16.5f, 19.f, 7.6f, 2.7f }, { -21.f, 22.f, 9.6f, 1.1f }, { 13.6f, 21.4f, 5.2f, 2.2f }, { 24.f, 20.f, 7.8f, 5.3f },
    { 27.f, 21.5f, 9.8f, .9f }, { 31.f, 19.5f, 8.4f, 3.6f }, { 36.f, 22.f, 10.4f, 4.8f },
};
#define PALMS (sizeof(GROVE) / sizeof(GROVE[0]))

// The leaves grow in rings, from the young ones that stand up to the old ones that hang.
typedef struct { float count, length, rise, bend; } Ring;
constant Ring CROWN[] = {
    { 7.f, 2.1f, 2.0f, .34f }, { 11.f, 2.7f, 1.45f, .36f }, { 13.f, 3.1f, 1.0f, .36f },
    { 13.f, 3.2f, .55f, .36f }, { 13.f, 3.1f, .12f, .36f }, { 11.f, 2.6f, -.38f, .40f },
};
#define RINGS 6
#define CROWN_SIZE 4.8f

// p is seen from the heart of the crown.
float leaves(V3 p, float turn) {
    float d = 1e3f, angle = atan2(p.z, p.x), radius = length(p.xz);
    for (int k = 0; k < RINGS; k++) {
        Ring ring = CROWN[k];
        float step = 6.2831853f / ring.count, start = turn + k * .37f, index = round((angle - start) / step);
        float luck = hash((int)index + 40, k, (int)(turn * 10));
        float around = angle - start - index * step + (luck - .5f) * .16f;
        float out = radius * cos(around), aside = fabs(radius * sin(around)), size = ring.length + .6f * luck, share = out / size;
        float rise = ring.rise + .25f * luck, height = p.y - rise * out + ring.bend * out * out, slope = rise - 2 * ring.bend * out;
        float flat = 1.f / sqrt(1 + slope * slope), inside = max(out - size, -out);
        // Thin leaflets on both sides of a stem. They point to the tip and hang a little.
        float width = .42f * sqrt(clamp(share * 3.f + .12f, 0.f, 1.f) * clamp(1.f - share, 0.f, 1.f));
        float leaflet = (out - aside * 1.5f) * 9.f;
        leaflet = (fabs(leaflet - round(leaflet)) - .19f + .22f * aside) / 14.f;
        float blade = max(max((fabs(height + .7f * aside) - .008f) * flat, aside - width), max(leaflet, inside));
        float stem = max(length((V2)(height * flat, aside)) - .02f * (1.25f - share), inside);
        d = min(d, min(blade, stem));
    }
    return d;
}

Hit palm(V3 point, constant Palm *tree) {
    V3 p = point - (V3)(tree->x, 0, tree->z);
    float lean = .035f * p.y * p.y / tree->height;
    p.x -= lean * 1.2f * sin(tree->turn);
    p.z -= lean * cos(tree->turn);

    V3 crown = p - (V3)(0, tree->height, 0);
    float to_crown = length(crown) - CROWN_SIZE, to_trunk = max(length(p.xz) - .6f, p.y - tree->height);
    if (min(to_crown, to_trunk) > .5f) { Hit far = { min(to_crown, to_trunk), LEAF }; return far; }

    // The scars of the old leaves go around the trunk.
    float scar = p.y * 3.4f + atan2(p.z, p.x) * .3183f;
    float trunk = length(p.xz) - .17f - .07f * fabs(scar - floor(scar) - .5f) - .10f * exp(-p.y * 1.4f);
    Hit hit = { max(trunk, p.y - tree->height) * .7f, TRUNK };
    hit = nearer(hit, length(crown * (V3)(1, .7f, 1) + (V3)(0, .15f, 0)) - .30f, TRUNK);
    return nearer(hit, to_crown > 0 ? to_crown + .3f : leaves(crown, tree->turn) * .6f, LEAF);
}

// ---------------------------------------------------------------- the whole scene

float ground(V3 p) {
    float ripples = sin((p.z * 1.6f + p.x * .5f + noise((V3)(p.x * .5f, 9, p.z * .5f)) * 3.f) * 6.f);
    return .5f * (noise((V3)(p.x * .12f, 0, p.z * .12f)) - .5f) + .06f * noise((V3)(p.x * .9f, 3, p.z * .9f)) + .012f * ripples;
}

#define TOP 18.f

Hit scene(V3 p) {
    Hit hit = { (p.y - ground(p)) * .8f, SAND };
    if (p.y > TOP) { hit.distance = p.y - TOP + 1.f; return hit; }
    for (int i = 0; i < BUILDINGS; i++) { Hit b = building(p, &TOWN[i]); hit = nearer(hit, b.distance, b.material); }
    for (int i = 0; i < PALMS; i++) { Hit t = palm(p, &GROVE[i]); hit = nearer(hit, t.distance, t.material); }
    return hit;
}

V3 normal_at(V3 p, float e) {
    V2 k = (V2)(1, -1);
    return normalize(k.xyy * scene(p + k.xyy * e).distance + k.yyx * scene(p + k.yyx * e).distance
        + k.yxy * scene(p + k.yxy * e).distance + k.xxx * scene(p + k.xxx * e).distance);
}

// How far the ray goes, or -1 when it leaves the scene.
float follow(V3 from, V3 direction, float far, int steps, int *material) {
    float t = 0;
    for (int i = 0; i < steps && t < far; i++) {
        Hit hit = scene(from + direction * t);
        if (hit.distance < .00022f * t + .0012f) { *material = hit.material; return t; }
        t += hit.distance;
    }
    return -1;
}

// ---------------------------------------------------------------- light

#define CAMERA (V3)(2.f, 2.f, -13.f)
#define LOOK_AT (V3)(3.6f, 6.6f, 30.f)
#define FOCAL 1.16f
#define SUN (V3)(.82f, .25f, -.27f)
#define SUN_POWER 2.35f
// The bright part of the sky, behind the tower.
#define GLOW (V3)(.40f, .19f, 1.f)
#define DUST 62.f

float sky(V3 direction) {
    float y = max(direction.y, 0.f), glow = max(0.f, dot(direction, normalize(GLOW)));
    float cloud = rough((V3)(direction.x * 3.f, direction.y * 15.f + direction.x * 1.6f, 2.f));
    cloud = smoothstep(.36f, .72f, cloud) * smoothstep(0.f, .10f, direction.y);
    return .085f + .17f * exp(-y * 3.2f) + .46f * pow(glow, 14.f) + .40f * pow(glow, 70.f) + cloud * (.045f + .26f * pow(glow, 9.f));
}

V3 scattered(V3 normal, uint *state) {
    float z = chance(state) * 2 - 1, angle = 6.2831853f * chance(state), radius = sqrt(max(0.f, 1 - z * z));
    return normalize(normal + .999f * (V3)(radius * cos(angle), radius * sin(angle), z));
}

float brightness_of(int material, V3 p) {
    switch (material) {
        case SAND: return .46f;
        case MUD: return .20f + .34f * rough(p * 2.3f) + .10f * noise(p * (V3)(30.f, 44.f, 30.f));
        case PLASTER: return .82f;
        case WOOD: return .16f;
        case LEAF: return .20f;
        default: return .22f;
    }
}

// One ray for every pixel, with its way over two more surfaces. light.py calls it many times and takes the average.
kernel void render(global float4 *picture, int width, int pass, int height) {
    int column = get_global_id(0), row = get_global_id(1), material = SAND;
    uint state = (uint)(column + row * width) * 9781u + pass * 6271u + 17u;
    next_random(&state);
    state ^= (uint)pass * 2654435769u;
    next_random(&state);

    V2 at = ((V2)(column + chance(&state), row + chance(&state)) - (V2)(width, height) * .5f) / width;
    V3 forward = normalize(LOOK_AT - CAMERA), right = normalize(cross((V3)(0, 1, 0), forward)), up = cross(forward, right);
    V3 from = CAMERA, direction = normalize(forward * FOCAL + right * at.x - up * at.y), sun = normalize(SUN);
    float light = 0, share = 1, air = sky(direction), depth = -1;

    for (int bounce = 0; bounce < 3; bounce++) {
        float t = follow(from, direction, bounce ? 30.f : 120.f, bounce ? 110 : 420, &material);
        if (t < 0) { light += share * (bounce ? .9f * sky(direction) : air); break; }
        if (bounce == 0) depth = t;
        if (material == LAMP) { light += share * (bounce ? 1.2f : 2.4f); break; }

        V3 p = from + direction * t, normal = normal_at(p, .003f + .00028f * t);
        if (material == LEAF && dot(normal, direction) > 0) normal = -normal;
        share *= brightness_of(material, p);

        V3 to_sun = normalize(sun + .03f * scattered(sun, &state));
        float facing = dot(normal, to_sun);
        int ignored;
        if (facing > 0) light += follow(p + normal * .02f, to_sun, 45.f, 130, &ignored) < 0 ? share * facing * SUN_POWER : 0;
        else if (material == LEAF) light -= share * .25f * facing * SUN_POWER;
        from = p + normal * .02f;
        direction = scattered(normal, &state);
    }
    if (depth > 0) light = mix(light, air * .8f, 1 - exp(-max(depth - 14.f, 0.f) / DUST));
    picture[column + row * width] += (float4)(light, light, light, 1);
}
