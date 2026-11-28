"""Functional parity for every popup (legacy and native React components)."""
import os
from playwright.sync_api import sync_playwright, expect
from test_business import fixture, attr, click

IS_REACT = os.environ.get('HUD_SCRIPT','').startswith('dist/')


def open_panel(page, sec):
    if page.locator('[data-sec='+sec+']').get_attribute('aria-expanded') != 'true':
        click(page, '[data-sec='+sec+']')
    panel=page.locator('#tm-popup-'+sec)
    expect(panel).to_be_visible()
    if IS_REACT:
        assert panel.get_attribute('data-hud-react') == sec
    return panel


def run(browser):
    page, errors = fixture(browser, False, inventory=True)
    page.evaluate("""() => {
        const fields = {
            repeating_attack_atk_atkname:'Épée',
            repeating_traits_trait_name:'Vision <b>nocturne</b>',
            repeating_traits_trait_description:'Première ligne\\nDeuxième ligne',
            repeating_traits_trait_source:'racial',
            'repeating_spell-1_spell_spellname':'Bouclier',
            'repeating_spell-1_spell_spelldescription':'Un bouclier invisible.',
            'repeating_spell-1_spell_spellprepared':'1',
            'repeating_spell-1_spell_spellcomp_v':'1',
            'repeating_spell-1_spell_spellrange':'Personnel',
            'repeating_spell-1_spell_spellcastingtime':'1 réaction',
            repeating_savemod_mod_global_save_name:'Bénédiction',
            repeating_savemod_mod_global_save_roll:'1d4',
            repeating_savemod_mod_global_save_active_flag:'0'
        };
        for(const [name,current] of Object.entries(fields)) fixture.a.attribs.create({name,current});
        window.__ROLL20_HUD_DEBUG__.hardRefresh();
        const chat=document.createElement('div'); chat.id='textchat-input';
        chat.innerHTML='<textarea></textarea><button type="button">Send</button>';
        window.sent=[];
        chat.querySelector('button').addEventListener('click',()=>sent.push(chat.querySelector('textarea').value));
        document.body.append(chat);
    }""")
    for sec, count in [('attr',6),('jds',6),('skill',18)]:
        panel=open_panel(page,sec)
        assert panel.locator('[data-cmd]').count()==count
        panel.locator('[data-cmd]').first.click()
        assert 'Alpha|' in page.evaluate('sent.at(-1)')
    print('PASS all command grids and chat actions')
    panel=open_panel(page,'combat')
    expect(panel.locator('[data-sheet-action]')).to_contain_text('Épée')
    panel.locator('[data-sheet-action]').click()
    assert 'repeating_attack_atk_attack' in page.evaluate('sent.at(-1)')
    print('PASS combat action uses current character')
    panel=open_panel(page,'characters')
    search=panel.locator('[data-char-filter]')
    search.fill('Al')
    expect(panel.locator('[data-char-select]')).to_have_count(1)
    assert page.evaluate('document.activeElement.dataset.charFilter') == '1'
    panel.locator('[data-char-filter-clear]').click()
    expect(panel.locator('[data-char-select]')).to_have_count(2)
    print('PASS character search, clear and focus')
    panel=open_panel(page,'traits')
    panel.locator('[data-trait-item]').click()
    expect(panel.locator('.tm-detail-title')).to_have_text('Vision <b>nocturne</b>')
    assert panel.locator('.tm-detail-title b').count()==0
    expect(panel.locator('.tm-detail-body')).to_contain_text('Première ligne')
    print('PASS trait selection, multiline description and text escaping')
    panel=open_panel(page,'spells')
    expect(panel.locator('.tm-detail-title')).to_have_text('Bouclier')
    expect(panel.locator('.tm-spell-meta')).to_contain_text('Personnel')
    panel.locator('[data-spell-toggle-all]').click()
    panel.locator('[data-spell-mem-rowid=spell]').uncheck()
    assert attr(page,'a','repeating_spell-1_spell_spellprepared')=='0'
    panel.locator('[data-spell-mem-rowid=spell]').check()
    assert attr(page,'a','repeating_spell-1_spell_spellprepared')=='1'
    print('PASS spell detail, filter and preparation writes')
    panel=open_panel(page,'mods')
    flag='repeating_savemod_mod_global_save_active_flag'
    panel.locator('[data-mod-attr='+flag+']').check()
    assert attr(page,'a',flag)=='1'
    assert '1d4' in attr(page,'a','global_save_mod')
    panel.locator('[data-mod-attr='+flag+']').uncheck()
    assert attr(page,'a',flag)=='0'
    print('PASS global modifier toggle and derived roll')
    for sec in ['settings','currency','resource','equipment']:
        open_panel(page,sec)
    assert not errors,errors
    print('PASS remaining popup lifecycle, no uncaught page errors')
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        options={'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser=playwright.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
