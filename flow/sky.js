// One dusk sky for everything: the dome, the haze, the river and the reflections in the train.
export const SKY_GLSL = `
vec3 skyb(vec3 r){ float y=r.y,u=max(y,0.),s=max(0.,dot(normalize(r.xz+1e-5),vec2(.7071,-.7071)));
  vec3 c=mix(vec3(.052,.086,.118),vec3(.008,.021,.046),smoothstep(-.02,.5,y));
  c+=exp(-pow(u*5.5+1e-4,1.3))*pow(s+1e-4,5.)*vec3(.34,.125,.035)+exp(-u*14.)*s*s*vec3(.085,.046,.028);
  return c*mix(1.,.6,clamp(-y*2.5,0.,1.)); }`;
export const NOISE_GLSL = `
float h2(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}`;
