// node tests/browser/w01Local.cjs (Playwright + Chrome). Synthetic chat, real adapter and registry.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const repo = path.resolve(__dirname,'../..');
const out = process.env.W01_ART;
const store = new Map();
function write(k,v) {
  store.set(k,structuredClone(v));
  if (out) fs.writeFileSync(path.join(out,k+'.json'),JSON.stringify(v,null,2));
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:860}});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url = new URL(route.request().url());
      if (url.origin!=='https://local.test') return route.abort();
      if (url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><body style="background:#0d2020;color:#f2e4c5">'});
      if (!/^\/(modules|core)\/[\w/-]+\.js$/.test(url.pathname)) return route.abort();
      return route.fulfill({contentType:'text/javascript',path:path.join(repo,url.pathname)});
    });
    await page.exposeFunction('persist',write);
    await page.goto('https://local.test/');
    await page.evaluate(async()=>{
      const {createStHostAdapter}=await import('/core/stHostAdapter.js');
      const R=await import('/modules/l2WidgetRegistry.js');
      const {default:w}=await import('/modules/l2Widgets/tianming-zaohua-tai.js');
      const key=R.L2_WIDGET_METADATA_KEY,id=w.id;
      const root=document.body.attachShadow({mode:'open'});
      const wait=ms=>new Promise(r=>setTimeout(r,ms));
      window.setup=(tag,options={})=>{
        window.h?.host.destroy();
        R.clearL2Widgets();
        const row=()=>({类型:'被动',效果:'',使用状态:'常驻',压制状态:'正常'});
        const stat={世界:{当前地点:'测试山'},主角:{姓名:'测试',性别:'女',年龄:27,境界:'化神期（DC:97）',储物袋:{下品灵石:{数量:25000}},气运:{剑痴:row(),重瞳者:row()}},人物:{},道侣:{},玉简:{},灵宠:{},$器灵台词:['道主，瞧瞧手里的剑。']};
        const seed={schemaVersion:4,actStage:0,zaohuaEssence:500,slots:{slot_1:{enhanceLevel:2},slot_2:{enhanceLevel:1}}};
        if (options.occupied) {
          stat.主角.气运.剑痴.压制状态='造化台借调';
          seed.actStage=1;seed.firstCondenseBonusClaimed=true;seed.slots.slot_1.fortuneName='剑痴';
        }
        const ctx={chatId:tag,name2:'《道渊》v5.6',extensionSettings:{},chatMetadata:{[key]:{[id]:seed}},chat:[{mes:'开局'},{mes:'测试',swipe_id:0,variables:[{stat_data:stat}]}],
          async saveMetadata(){
            await wait(30);
            if(options.failSave || (options.finalFail && writes)) return false;
            await persist(tag+'-widget',ctx.chatMetadata[key][id]);return true;
          }};
        let writes=0;
        const win={SillyTavern:{getContext:()=>ctx},Mvu:{getMvuData:()=>ctx.chat.at(-1).variables[0],async replaceMvuData(next){
          writes++;
          if(options.fallback)throw Error('MVU 写入失败，触发宿主后备路径');
          ctx.chat.at(-1).variables=[structuredClone(next)];
          await persist(tag+'-card',next.stat_data);
        }}};
        const host=createStHostAdapter({win,lazyManifestOverride:[]});
        const widget=R.registerL2Widget(w),notes=[];
        root.innerHTML='<style>'+w.css+'</style><main class="is-mobile-mode"><section></section><aside></aside></main>';
        const main=root.querySelector('section'),aside=root.querySelector('aside');
        const deps={side:'user',actualSide:'user',chatId:tag,isDaoyuan:true,getStatData:()=>host.getSnapshot().statData,
          getWidgetState:host.getL2WidgetState,setWidgetState:host.setL2WidgetState,
          mutateStatData:options.reject?async()=>({ok:false,reason:'拒写'}):options.offline?async()=>{throw Error('断线')}:host.mutateStatDataSafeViaMvu,
          resolvePortrait:()=>({url:'/missing-test.jpg',fallbackUrl:'/missing-fallback.jpg'}),
          evictDeadPortrait:url=>url,
          notify:(k,m)=>notes.push([k,m]),openSubModal:spec=>spec.render(aside),closeSubModal:()=>aside.replaceChildren()};
        const bridge=R.createL2WidgetBridge(widget,deps);
        const mount=()=>w.mount(main,bridge,{side:'user'});
        mount();
        const click=(key,value)=>{
          const sel='[data-tmzh-'+key+(value?'="'+value+'"':'')+']';
          const el=root.querySelector(sel);if(!el)throw Error(sel+' '+notes.join(' '));
          el.click();return el;
        };
        const get=()=>host.getL2WidgetState(id);
        const data=()=>({state:get(),stat:ctx.chat.at(-1).variables[0].stat_data,notes,writes});
        window.h={host,click,ctx,get,bridge,main,aside,mount,data,notes,wait,w,root,widget,deps,R,id,key};
      };
    });
    const cases=[];
    for(const tag of ['double','cancel','stale','branch','fallback','reject','offline','failSave','borrow','finalFail','external','chat','legacy']){
      const row=await page.evaluate(async tag=>{
        setup(tag,{[tag]:true,occupied:['fallback','reject','offline','failSave','legacy'].includes(tag)});
        const {click,wait,ctx,aside,data,get,main,notes,mount}=h;
        const confirm=async()=>{
          const btn=click('confirm');btn.click();
          for(let i=0;i<100&&aside.childElementCount;i++)await wait(25);
        };
        if(tag==='legacy'){
          click('unequip','slot_1');
          if(aside.childElementCount || !notes.at(-1)?.[1].includes('凭据'))throw Error('legacy release');
          return {tag,...data()};
        }
        if(tag==='external' || tag==='finalFail'){
          click('equip','slot_1');click('pick','剑痴');await confirm();
          mount();
          if(tag==='finalFail'){
            if(!main.textContent.includes('待核对')||!main.querySelector('[data-tmzh-enhance]').disabled)throw Error('missing freeze');
            return {tag,...data()};
          }
          click('unequip','slot_1');
          ctx.chat.at(-1).variables[0].stat_data.主角.气运.剑痴.压制状态='外部封印';
          await confirm(); mount();
          if(!main.textContent.includes('待核对')||main.querySelector('[data-tmzh-jump-lingxi]'))throw Error('stale assistant');
          return {tag,...data()};
        }
        if(tag==='borrow'){
          click('equip','slot_1');click('pick','剑痴');await confirm();
          const first=data();
          if(get().zaohuaEssence!==525)throw Error('first '+JSON.stringify(first).slice(-700));
          mount();
          click('equip','slot_2');click('pick','重瞳者');await confirm();
          click('equip','slot_2');click('pick','剑痴');
          const text=aside.textContent;await confirm();
          const moved=data();
          click('unequip','slot_2');await confirm();
          return {tag,first,moved,text,...data()};
        }
        click('enhance','slot_1');
        if(tag==='cancel')click('cancel');
        else{
          if(tag==='stale')ctx.chatMetadata[Object.keys(ctx.chatMetadata)[0]]['tianming-zaohua-tai'].zaohuaEssence=79;
          if(tag==='chat')ctx.chatId='new-chat';
          if(tag==='branch')ctx.chat.at(-1).swipe_id=1;
          await confirm();
        }
        if(tag==='reject'||tag==='offline'){mount();const b=main.querySelector('[data-tmzh-enhance="slot_1"]');b?.click();await wait(80)}
        return {tag,...data()};
      },tag);
      write(tag+'-result',row);
      console.log(tag,row.state.zaohuaEssence,row.state.slots.slot_1.enhanceLevel,row.writes,row.notes);
      cases.push(row);
    }
    for(const row of cases){
      const {tag,state,stat,notes}=row;
      if(tag==='external'){
        assert.equal(stat.主角.气运.剑痴.压制状态,'外部封印');
        assert.equal(row.writes,1);assert.equal(state.zaohuaEssence,525);
      }else if(tag==='finalFail'){
        assert.equal(row.writes,1);assert.equal(notes.some(([k])=>k==='success'),false);
        assert.equal(store.get(tag+'-widget').v2.lingxiIntent.status,'needs_review');
        assert.equal(store.get(tag+'-card').主角.气运.剑痴.压制状态,'造化台借调');
      }else if(tag==='fallback'){
        assert.equal(row.writes,1);
        assert.equal(state.zaohuaEssence,420);
        assert.equal(stat.人物.灵汐.关系阶段,'本命器灵');
      }else if(tag==='double'){
        assert.equal(state.zaohuaEssence,420);assert.equal(state.slots.slot_1.enhanceLevel,3);
        assert.equal(store.get('double-widget').v2.preMigrationBackup.raw.zaohuaEssence,500);
        assert.equal(stat.主角.储物袋.下品灵石.数量,25000);
      }else if(tag==='borrow'){
        assert.match(row.text,/腾空/);assert.match(row.text,/归还/);
        assert.equal(row.moved.state.slots.slot_1.fortuneName,'');
        assert.equal(row.moved.state.slots.slot_2.fortuneName,'剑痴');
        assert.equal(row.moved.stat.主角.气运.重瞳者.压制状态,'正常');
        assert.equal(state.slots.slot_2.fortuneName,'');
        assert.equal(state.slots.slot_2.enhanceLevel,1);
        assert.equal(state.slots.slot_1.enhanceLevel,2);
        assert.equal(state.actStage,1);assert.equal(state.zaohuaEssence,525);
        assert.equal(stat.主角.气运.剑痴.压制状态,'正常');
        assert.equal(Object.keys(stat.人物.灵汐).length,11);
        assert.equal(Object.keys(stat.玉简.灵汐).length,5);
      }else{
        assert.equal(state.slots.slot_1.enhanceLevel,2,tag);
        assert.equal(notes.some(([k])=>k==='success'),false,tag);
        if(['reject','offline'].includes(tag))assert.equal(state.v2.lingxiIntent.status,'needs_review');
        else assert.equal(row.writes,0);
      }
    }
    const interaction=await page.evaluate(async()=>{
      setup('interaction');
      const {main,root,bridge,mount,click,wait,id,key,ctx,w,R,widget,deps}=h;
      const input=()=>main.querySelector('[data-tmzh-resonance-input]');
      const field=input();
      field.value='等雨停';field.dispatchEvent(new Event('input'));
      field.dispatchEvent(new CompositionEvent('compositionstart'));
      field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      field.dispatchEvent(new CompositionEvent('compositionend'));
      field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,bubbles:true}));
      let escapes=0;
      root.addEventListener('keydown',e=>{if(e.key==='Escape')escapes++},{once:true});
      field.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      await wait(80);
      const queue=bridge.getPendingActions().length;
      for(let i=0;i<20;i++)mount()();
      const replacement=R.createL2WidgetBridge(widget,{...deps});
      w.mount(main,replacement,{side:'user'});
      const draft=input().value;
      click('clear');
      const cleared=!bridge.getDraft();
      main.querySelector('details').open=true;
      for(let i=0;i<100 && main.querySelector('img');i++)await wait(25);
      const remaining=main.querySelectorAll('img').length;
      const seals=Array.from(main.querySelectorAll('.dyw-tmzh-portrait-thumb-wrap')).filter(n=>n.textContent.includes('灵')).length;
      ctx.chatMetadata[key][id].schemaVersion=9;
      mount();
      const readonly=main.textContent.includes('只可查看')&&input().disabled;
      return {draft,escapes,queue,cleared,remaining,seals,readonly};
    });
    write('interaction',interaction);
    assert.deepEqual(interaction,{draft:'等雨停',escapes:1,queue:0,cleared:true,remaining:0,seals:3,readonly:true});
    assert.deepEqual(errors,[]);
    console.log('W01 local pass', cases.length);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
