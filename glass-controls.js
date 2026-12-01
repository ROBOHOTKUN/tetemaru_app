import {createGlass} from './vendor/liquid-glass.js';

// Keep the optical layers separate from the live links, icons and labels.
class TetemaruGlass extends HTMLElement {
  connectedCallback() {
    if (this.closest('.selection-copy')) return;
    const base = this.classList.contains('dock-base');
    const radius = this.parentElement.classList.contains('goal-chips') ? 18 : 100;
    const light = document.createElement('span');
    light.className = 'glass-light';
    const scene = document.createElement('span');
    scene.className = 'glass-scene';
    this.replaceChildren(scene, light);
    this.layers = [
      createGlass(scene, {fit:true, radius, mode:'backdrop', refraction:base ? 14 : 8,
        bezel:.65, blur:1, chroma:0, specular:.38, fallback:'blur(8px) saturate(1.35)'}),
      createGlass(light, {fit:true, radius, clip:true, refraction:base ? 12 : 8,
        bezel:.55, curvature:3, specular:.68, specularWidth:1.6, chroma:0})
    ];
  }

  disconnectedCallback() {
    this.layers?.forEach(layer => layer.destroy());
  }
}
customElements.define('tete-glass', TetemaruGlass);
