// DOMRect and pointer positions are in viewport pixels. Fixed offsets and
// scrollHeight use local CSS pixels, which can differ under workspace zoom.
export const popupScale=el=>el.currentCSSZoom||parseFloat(getComputedStyle(document.documentElement).zoom)||1;
export function positionPopup(el,x,y){
  const factor=popupScale(el);
  el.style.left=x/factor+'px';
  el.style.top=y/factor+'px';
}
