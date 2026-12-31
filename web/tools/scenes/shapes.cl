// Shapes and noise shared by the scenes of AlUla and the Red Sea. A scene adds its model, then rays.cl follows the light.
typedef float2 V2;
typedef float3 V3;
typedef struct { float distance; int material; } Hit;
Hit nearer(Hit hit, float distance, int material) { if (distance < hit.distance) { hit.distance = distance; hit.material = material; } return hit; }
uint next_random(uint *state) { uint x = *state; *state = x * 747796405u + 2891336453u; uint word = ((x >> ((x >> 28) + 4)) ^ x) * 277803737u; return (word >> 22) ^ word; }
float chance(uint *state) { return (next_random(state) >> 8) * (1.f / 16777216.f); }
float hash(int x, int y, int z) { uint n = (uint)x * 374761393u + (uint)y * 668265263u + (uint)z * 2147483647u; n = (n ^ (n >> 13)) * 1274126177u; return ((n ^ (n >> 16)) & 0xffff) / 65535.f; }
float noise(V3 p) {
    V3 cell = floor(p), f = p - cell; f = f * f * (3.f - 2.f * f); int x = cell.x, y = cell.y, z = cell.z;
    float a = mix(mix(hash(x, y, z), hash(x + 1, y, z), f.x), mix(hash(x, y + 1, z), hash(x + 1, y + 1, z), f.x), f.y);
    float b = mix(mix(hash(x, y, z + 1), hash(x + 1, y, z + 1), f.x), mix(hash(x, y + 1, z + 1), hash(x + 1, y + 1, z + 1), f.x), f.y);
    return mix(a, b, f.z);
}
float rough(V3 p) { return noise(p) * .5f + noise(p * 2.1f + 3.f) * .25f + noise(p * 4.3f + 7.f) * .125f + noise(p * 9.1f) * .0625f; }
float rectangle(V2 p, V2 h) { V2 q = fabs(p) - h; return length(max(q, 0.f)) + min(max(q.x, q.y), 0.f); }
float box(V3 p, V3 h) { V3 q = fabs(p) - h; return length(max(q, 0.f)) + min(max(q.x, max(q.y, q.z)), 0.f); }
float triangle(V2 p, float w) { return max(dot((V2)(fabs(p.x) - w, p.y), (V2)(.8944f, .4472f)), -p.y); }
float in_row(float p, float spacing, float count) { float s = (count - 1) * .5f * spacing; return p + s - clamp(round((p + s) / spacing), 0.f, count - 1) * spacing; }
float soft_min(float a, float b, float k) { float h = max(k - fabs(a - b), 0.f) / k; return min(a, b) - h * h * k * .25f; }
float capsule(V3 p, V3 a, V3 b, float r) { V3 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.f, 1.f)) - r; }
V3 turned(V3 p, float a) { float c = cos(a), s = sin(a); return (V3)(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
