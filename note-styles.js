'use strict';

const noteStyles = {
  flat: 'Flat glow', prism: '3D prism', glass: 'Smoked glass', rails: 'Twin rails',
  comet: 'Comet', pixel: 'Pixel stack', marimba: 'Marimba', wire: 'Wireframe'
};

function drawNote(ctx,style,x,y,w,h,color,glow){
  const bottom=y+h, right=x+w, mid=x+w/2;
  ctx.save();
  ctx.fillStyle=color;ctx.strokeStyle=color;ctx.shadowColor=color;ctx.shadowBlur=glow;
  switch(style){
    case 'prism': {
      const depth=Math.min(7,w*.32),edge=right-depth;
      const face=ctx.createLinearGradient(x,0,edge,0);
      face.addColorStop(0,'white');face.addColorStop(.23,color);face.addColorStop(1,color);
      ctx.fillStyle=face;ctx.fillRect(x,y,edge-x,h);ctx.shadowBlur=0;
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+depth,y-depth);
      ctx.lineTo(right,y-depth);ctx.lineTo(edge,y);ctx.closePath();
      ctx.fillStyle=color;ctx.fill();ctx.fillStyle='#ffffff88';ctx.fill();
      ctx.beginPath();ctx.moveTo(edge,y);ctx.lineTo(right,y-depth);
      ctx.lineTo(right,bottom-depth);ctx.lineTo(edge,bottom);ctx.closePath();
      ctx.fillStyle=color;ctx.fill();ctx.fillStyle='#14091d77';ctx.fill();
      break;
    }
    case 'glass': {
      const face=ctx.createLinearGradient(x,0,right,0);
      face.addColorStop(0,color+'cc');face.addColorStop(.25,color+'25');
      face.addColorStop(.65,color+'45');face.addColorStop(1,color+'ad');
      ctx.fillStyle=face;ctx.lineWidth=Math.min(1.3,w*.15);
      ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(w*.4,5));ctx.fill();ctx.stroke();
      ctx.shadowBlur=0;ctx.fillStyle='#ffffffb0';ctx.fillRect(x+w*.22,y+2,w*.10,Math.max(1,h*.45));break;
    }
    case 'rails': {
      const rail=Math.max(1,w*.2);ctx.fillRect(x,y,rail,h);ctx.fillRect(right-rail,y,rail,h);
      ctx.fillRect(x,bottom-Math.min(h,rail),w,Math.min(h,rail));break;
    }
    case 'comet': {
      const trail=ctx.createLinearGradient(0,y,0,bottom);
      trail.addColorStop(0,color+'08');trail.addColorStop(.6,color+'8f');trail.addColorStop(1,color);
      ctx.fillStyle=trail;ctx.beginPath();ctx.moveTo(mid,y);ctx.lineTo(right,bottom-w*.22);
      ctx.quadraticCurveTo(mid,bottom+w*.22,x,bottom-w*.22);ctx.closePath();ctx.fill();
      ctx.fillStyle='#fffb';ctx.fillRect(x+w*.25,bottom-2,w*.5,2);break;
    }
    case 'pixel': {
      const unit=Math.max(2,Math.min(7,Math.floor(w*.43)));
      ctx.fillRect(x,y,w,h);ctx.shadowBlur=0;ctx.save();
      ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
      ctx.lineWidth=w;ctx.strokeStyle='#170e2488';ctx.setLineDash([1.5,unit]);
      ctx.beginPath();ctx.moveTo(mid,bottom);ctx.lineTo(mid,y);ctx.stroke();ctx.restore();break;
    }
    case 'marimba': {
      ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(w*.3,4));ctx.fill();ctx.shadowBlur=0;
      const dot=Math.min(w*.14,h*.1);
      ctx.fillStyle='#23192bc9';
      for(const cy of [y+Math.min(h*.24,7),bottom-Math.min(h*.24,7)]){
        ctx.beginPath();ctx.arc(mid,cy,dot,0,Math.PI*2);ctx.fill();
      }
      ctx.fillStyle='#fff5';ctx.fillRect(x+w*.1,y+h*.22,Math.max(1,w*.09),h*.56);break;
    }
    case 'wire': {
      const d=Math.min(w*.35,h*.25);
      ctx.lineWidth=Math.min(1.8,w*.2);ctx.beginPath();
      ctx.moveTo(mid,y);ctx.lineTo(right,y+d);ctx.lineTo(right,bottom-d);
      ctx.lineTo(mid,bottom);ctx.lineTo(x,bottom-d);ctx.lineTo(x,y+d);ctx.closePath();
      ctx.moveTo(x,y+d);ctx.lineTo(mid,y+d*2);ctx.lineTo(right,y+d);
      ctx.moveTo(mid,y+d*2);ctx.lineTo(mid,bottom);ctx.stroke();break;
    }
    default:
      ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(4,w/2));ctx.fill();ctx.shadowBlur=0;
      ctx.fillStyle='#ffffff85';ctx.fillRect(x+w*.18,y+3,Math.max(1,w*.19),Math.max(1,h-6));
  }
  ctx.restore();
}
