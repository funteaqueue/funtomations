// Foundry 14 · dnd5e 6 · Fantik's Automations 0.9.5
const api = game.modules.get('fantik-automations')?.api;
if (!api?.attacks?.sequence) {
    const data = {content:'<strong>Scorching Ray</strong> · Вогонь · 2d6 за промінь',
        speaker:ChatMessage.getSpeaker()};
    ChatMessage.applyRollMode(data, game.settings.get('core', 'rollMode'));
    await ChatMessage.create(data);
} else {
    const units = globalThis.canvas?.scene?.grid?.units ?? '';
    const svg = source => 'data:image/svg+xml,' + encodeURIComponent(source);
    const emblem = svg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 76"><defs><radialGradient id="g"><stop stop-color="#ff9340" stop-opacity=".42"/><stop offset=".65" stop-color="#e24322" stop-opacity=".14"/><stop offset="1" stop-color="#e24322" stop-opacity="0"/></radialGradient><linearGradient id="f" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#d9381e"/><stop offset=".55" stop-color="#ff8d3b"/><stop offset="1" stop-color="#fff0b5"/></linearGradient><path id="r" d="M160 38L276 19l-78 19 78 19z"/></defs><ellipse cx="160" cy="38" rx="110" ry="36" fill="url(#g)"/><g fill="url(#f)" opacity=".5"><use href="#r"/><use href="#r" transform="translate(320 0) scale(-1 1)"/></g><path d="M160 8c9 14 21 20 18 35-2 11-10 18-18 23-8-5-16-12-18-23-3-15 9-21 18-35z" fill="url(#f)"/><path d="M160 22c5 8 10 12 8 20-1 6-5 10-8 13-3-3-7-7-8-13-2-8 3-12 8-20z" fill="#fff5cc" opacity=".92"/><g fill="#ffd27d"><circle cx="112" cy="24" r="1.4"/><circle cx="208" cy="26" r="1.6"/><circle cx="126" cy="54" r="1.1"/><circle cx="196" cy="53" r="1.3"/></g></svg>');
    function renderCard({body,level}) {
        return `<div style="background:#211913;color:#ffebd4;border:1px solid #924122;border-radius:7px;padding:9px">
            <header style="font-size:15px">Scorching Ray<small style="color:#ffc286">${level} рів. · Вогонь</small></header>
            <img src="${emblem}" alt="" style="display:block;width:100%;height:46px;object-fit:contain;border:0">
            ${body}</div>`;
    }

    function animate({origin, assignments, sceneId}) {
        const spark = svg(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">
            <defs><radialGradient id="f"><stop stop-color="#fffbe1"/><stop offset=".17" stop-color="#ffda79"/>
            <stop offset=".43" stop-color="#ff761b" stop-opacity=".84"/><stop offset="1" stop-color="#f22601" stop-opacity="0"/></radialGradient></defs>
            <circle cx="48" cy="48" r="48" fill="url(#f)"/></svg>`);
        const size = canvas.dimensions.size;
        const sprites = [], emitters = [];
        assignments.forEach(({target},i) => {
            const dx = target.center.x-origin.center.x, dy = target.center.y-origin.center.y;
            const angle = Math.atan2(dy,dx), distance = Math.hypot(dx,dy);
            const offset = (i-(assignments.length-1)/2) * Math.min(size*.23, size/assignments.length);
            const start = i*85, end = start+Math.min(530,230+distance/size*20);
            const pose = (t,f,alpha,scaleX,scaleY) => ({t,alpha,rotation:angle,scaleX,scaleY,
                x:origin.center.x+dx*f-Math.sin(angle)*offset*(1-f),
                y:origin.center.y+dy*f+Math.cos(angle)*offset*(1-f)});
            const k = size/96;
            sprites.push({texture:'spark',blend:'add',afterimages:{count:5,lagMs:14,maxAlpha:.55},
                keyframes:[pose(start,0,0,.1*k,.1*k),pose(start+65,.05,1,.5*k,.38*k),
                    pose(end-45,.85,1,Math.min(distance/96,1.45*k),.22*k),
                    pose(end,1,1,.65*k,.65*k),pose(end+180,1,0,1.15*k,1.15*k)]});
            emitters.push({texture:'spark',blend:'add',burst:10,start:end,
                spawn:{x:target.center.x,y:target.center.y},velocity:{type:'radial',speed:[size*.5,size*2.1]},
                life:[.18,.42],scaleStart:[.05*k,.13*k],scaleEnd:0,gravityY:size*1.3});
        });
        return api.vfx.play({sceneId,duration:assignments.length*85+1000,textures:{spark},sprites,emitters,
            visibilityTokens:[origin.document.uuid,...assignments.map(a=>a.target.document.uuid)]});
    }

    await api.attacks.sequence({
        animate, renderCard,
        buttons:['damage'], // [] показує лише результати
        diceStyle:{
            attack:{color:'#ffda92', dsn:{
                foreground:'#ffcf7a', background:'#261e1c', outline:'#0f0908',
                edge:'#ff6a1a', texture:'fire', material:'metal'
            }},
            damage:{color:'#ff9f65', icon:'dice-d6', dsn:{
                foreground:'#fff1c2', background:'#c93214', outline:'#380904',
                edge:'#ff962e', texture:'fire', material:'metal'
            }}
        },
        name:'Scorching Ray', baseLevel:2,
        item:typeof item === 'undefined' ? null : item,
        activity:typeof activity === 'undefined' ? null : activity,
        count:({level}) => level+1,
        allowRepeatedTargets:true,
        range:/^(m|м|met(?:er|re)s?|метр[иів]*)$/i.test(units) ? 36 : 120,
        damage:'2d6', damageType:'fire'
    });
}
