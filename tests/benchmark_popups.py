"""Offline comparative fixture measurements; not a real Roll20 performance claim."""
import json
import os
from pathlib import Path
from statistics import median
from playwright.sync_api import sync_playwright
import test_business

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'dist'/'qualification-metrics.json'


def measure(browser, script):
    test_business.SCRIPT=script
    page,errors=test_business.fixture(browser,False,inventory=True)
    page.evaluate("""() => {
        for(let i=0;i<60;i++){
            const fields={
                ['repeating_spell-1_spell'+i+'_spellname']:'Sort '+i,
                ['repeating_spell-1_spell'+i+'_spelldescription']:'Description de test '+i,
                ['repeating_spell-1_spell'+i+'_spellprepared']:'1',
                ['repeating_inventory_item'+i+'_itemname']:'Objet '+i,
                ['repeating_inventory_item'+i+'_itemweight']:'1',
                ['repeating_inventory_item'+i+'_equipped']:'0'
            };
            for(const [name,current] of Object.entries(fields)) fixture.a.attribs.create({name,current});
        }
        window.__ROLL20_HUD_DEBUG__.hardRefresh();
    }""")
    raw=page.evaluate("""() => {
        const result={};
        for(const sec of ['settings','characters','equipment','spells','combat']){
            const toggle=document.querySelector('[data-sec="'+sec+'"]');
            const times=[];
            let nodes=0;
            for(let i=0;i<6;i++){
                const start=performance.now();
                toggle.click();
                const popup=document.querySelector('#tm-popup-'+sec);
                if(!popup) throw Error('popup missing: '+sec);
                // Force layout so measured open cost includes synchronous rendering.
                popup.getBoundingClientRect();
                times.push(performance.now()-start);
                nodes=popup.querySelectorAll('*').length;
                toggle.click();
            }
            result[sec]={times:times.slice(1),nodes};
        }
        return result;
    }""")
    assert not errors,errors
    page.close()
    return {'script_bytes':script.stat().st_size,
            'popups':{key:{'median_ms':round(median(value['times']),3),
                          'samples_ms':[round(x,3) for x in value['times']],
                          'nodes':value['nodes']} for key,value in raw.items()}}


if __name__=='__main__':
    with sync_playwright() as p:
        opts={'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser=p.chromium.launch(**opts)
        try:
            result={'scope':'synthetic Chromium fixture; 60 spells and 62 inventory rows; five measured opens per popup after one warm-up; no production timing',
                    'browser':browser.version,
                    'legacy':measure(browser,ROOT/'roll20_hud.user.js'),
                    'react':measure(browser,ROOT/'dist'/'roll20-hud-react.user.js')}
        finally:
            browser.close()
    OUT.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(OUT.read_text(encoding='utf-8'))
    print('PASS comparative popup measurements and no uncaught exceptions')
