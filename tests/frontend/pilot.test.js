'use strict'
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const test = require('node:test')
const assert = require('node:assert/strict')
const src = path.join(__dirname, '../../site/src')
const consent = fs.readFileSync(path.join(src, 'components/Consent.astro'), 'utf8')
const link = fs.readFileSync(path.join(src, 'scripts/calculation-link.js'), 'utf8')
const trial = {link, code: consent.match(/<script define:vars=[^>]+>([\s\S]*?)<\/script>/)[1]}
const query = 'utm_source=trial_a&utm_medium=demo&utm_campaign=synthetic'
const entry = '/kurs/?' + query
const goal = 'compare-manual-v1'
const other = ['/en/rates/', '/kurs/euro/', '/kurs/dollar/', '/kurs/yuan/', '/kurs/nalogi/']

// Only the two inline scripts run. The DOM records insertions and never fetches a script.
function visit(route, {version=trial, pilot=true, choice='yes-kurs-v1', removeFails=false, writeFails=false, hitFails=false, channel, referrer='', blocked=false, missing=false}={}) {
  const location = new URL(route, 'https://example.test')
  const calc = !missing && ['/kurs/', ...other].includes(location.pathname)
  const window = new EventTarget(), document = new EventTarget(), box = new EventTarget()
  const tags = [], calls = []
  window.ym = (id, method, value) => {
    calls.push([method,value])
    if (method==='hit' && hitFails) throw Error('hit failed')
  }
  if(channel) window.BroadcastChannel = class {
    constructor() { channel.push(this) }
    postMessage(data) { for(const tab of channel) if(tab!==this) tab.onmessage?.({data}) }
  }
  const warning={hidden:true}
  document.referrer = referrer
  document.documentElement = {dataset:{}}
  document.getElementById = id => id === 'consent' ? box : id === 'consent-warning' ? warning : calc ? {} : null
  document.createElement = () => ({})
  document.getElementsByTagName = () => [{parentNode:{insertBefore:tag=>tags.push(tag)}}]
  document.cookie = ''
  let reloads=0,links=0
  location.reload = () => { reloads++ }
  document.addEventListener('curva:link',()=>links++)
  const history = {replaceState(_,title,url) {
    if (blocked) throw Error('blocked')
    location.href = new URL(url, location).href
  }}
  const localStorage = {getItem:()=>choice, setItem:(_,v)=>{if(writeFails)throw Error('blocked');choice=v}, removeItem:()=>{if(removeFails) throw Error('blocked');choice=null}}
  const ctx = vm.createContext({document,window,history,location,URL,URLSearchParams,Event,localStorage,
    COUNTER:123,PILOT:pilot,CAMPAIGNS:pilot?[query]:[]})
  if (calc) vm.runInContext(version.link,ctx)
  vm.runInContext(version.code,ctx)
  const action = (on, selector, value) => {
    const e = new Event('click')
    Object.defineProperty(e,'target',{value:{closest:s=>s===selector?{dataset:{consent:value}}:null}})
    on.dispatchEvent(e)
  }
  return {tags,calls,location,warning,reloads:()=>reloads,links:()=>links,stored:()=>choice,
    choose:v=>action(box,'[data-consent]',v),
    revoke:()=>action(document,'[data-consent-revoke]'),
    send:name=>!document.dispatchEvent(new CustomEvent('curva:goal',{detail:name,cancelable:true})),
    navigate:hash=>{location.hash=hash;window.dispatchEvent(new Event('popstate'))}}
}

test('pilot is enabled without campaigns and can be disabled',()=>{
  const config=fs.readFileSync(path.join(src,'data/measurement.ts'),'utf8')
  assert.match(config,/^export const PILOT = true;$/m)
  assert.match(config,/^export const CAMPAIGNS: string\[\] = \[\];$/m)
  for (const route of ['/kurs/',entry,...other]) assert.equal(visit(route,{pilot:false}).tags.length,0)
})
test('calculator disables tag manager and ecommerce without changing the landing page',()=>{
  for (const route of ['/kurs/',entry]) {
    const v=visit(route)
    v.tags[0].onload()
    const options=v.calls[0][1]
    assert.equal(options.disableYtm,true)
    assert.equal(options.ecommerce,false)
  }
  const home=visit('/',{choice:'yes-v2'})
  home.tags[0].onload()
  assert.equal(home.calls[0][1].disableYtm,undefined)
  assert.equal(home.calls[0][1].ecommerce,undefined)
})
test('earlier permission does not cover the calculator',()=>{
  for(const choice of ['yes','yes-v2','no',null]) {
    const v=visit(entry,{choice})
    assert.equal(v.tags.length,0)
    assert.equal(v.send(goal),false)
  }
})
test('opening a calculation starts a clean document before reading the form',()=>{
  for(const loaded of [false,true]) {
    const v=visit(entry)
    if(loaded) v.tags[0].onload()
    v.navigate('#v=1&cur=USD&sum=7412&date=01.01.2020')
    assert.equal(v.reloads(),1)
    assert.equal(v.links(),0)
    assert.equal(v.send(goal),false)
    if(loaded) assert.equal(v.calls.at(-1)[0],'destruct')
  }
})
test('revocation still blocks collection when removal fails',()=>{
  const v=visit(entry,{removeFails:true})
  v.tags[0].onload()
  v.revoke()
  assert.equal(v.stored(),'no')
  assert.equal(v.calls.at(-1)[0],'destruct')
  assert.equal(v.send(goal),false)
})
test('exclude the other five calculators even with the exact campaign',()=>{
  for (const route of other) for (const tail of ['', '?'+query])
    assert.equal(visit(route+tail).tags.length,0,route)
})
test('missing calculator must not fall through to landing behaviour',()=>{
  for (const route of ['/kurs/',...other]) assert.equal(visit(route,{missing:true}).tags.length,0)
})
test('campaign and comparison are not added to the landing pages',()=>{
  for (const route of ['/','/en/','/privacy/']) {
    assert.equal(visit(route+'?'+query).tags.length,0)
    const v=visit(route,{choice:'yes-v2'})
    assert.equal(v.tags.length,1)
    assert.equal(v.send(goal),false)
    assert.equal(v.send('go-kurs'),true)
  }
})
test('only clean baseline and exact campaign with consent, only comparison goal',()=>{
  for(const route of ['/kurs/',entry]) {
    const v=visit(route,{choice:null})
    assert.equal(v.tags.length,0)
    assert.equal(v.send(goal),false)
    v.choose('yes')
    assert.equal(v.tags.length,1)
    assert.equal(v.stored(),'yes-kurs-v1')
    assert.equal(v.location.search,'')
    for (const name of ['calc-web','copy-web','dl-exe','copy-success-v1','go-kurs-header-v1','calc-manual-v1','go-kurs','share-handoff-v1','unknown']) assert.equal(v.send(name),false,name)
    assert.equal(v.send(goal),true)
    assert.equal(v.send(goal),false)
    v.tags[0].onload()
    assert.equal(v.send(goal),false)
    assert.equal(v.calls[0][0],'init')
    assert.equal(v.calls[0][1].clickmap,false)
    assert.deepEqual(v.calls.slice(1),[['hit','https://example.test'+route],['reachGoal',goal]])
    v.revoke()
    assert.equal(v.send(goal),false)
  }
})
test('reject every calculation link including a currency-only prefix',()=>{
  for(const tail of ['?sum=7412','?date=01.01.2020','?cur=USD','?cur=USD&'+query,'?'+query+'&ref=02.01.2020','#v=1&cur=USD&sum=7412&date=01.01.2020'])
    assert.equal(visit('/kurs/'+tail).tags.length,0,tail)
})
test('reject duplicates, unknown parameters, unsafe referrer, refusal and failed cleanup',()=>{
  for(const tail of ['&utm_source=trial_a','&x=1','#other','&utm_term=demo']) assert.equal(visit(entry+tail).tags.length,0)
  for(const opts of [{referrer:'https://example.test/?sum=7412'},{choice:'no'},{blocked:true},{pilot:false}])
    assert.equal(visit(entry,opts).tags.length,0)
})
test('navigation to a calculation suppresses pending calls',()=>{
  const v=visit(entry)
  assert.equal(v.send(goal),true)
  v.navigate('#v=1&cur=USD&sum=7412&date=01.01.2020')
  v.tags[0].onload()
  assert.deepEqual(v.calls,[])
  assert.equal(v.send(goal),false)
})
test('revocation before the script loads drops queued comparisons',()=>{
  const v=visit(entry)
  assert.equal(v.send(goal),true)
  v.revoke()
  v.tags[0].onload()
  assert.deepEqual(v.calls,[])
  assert.equal(v.send(goal),false)
})
test('vendor load failure leaves no active measurement session',()=>{
  const v=visit(entry)
  assert.equal(v.send(goal),true)
  v.tags[0].onerror()
  assert.equal(v.send(goal),false)
  assert.deepEqual(v.calls,[])
})

test('hit failure after init stops the tag and discards queued comparisons',()=>{
  const v=visit(entry,{hitFails:true})
  assert.equal(v.send(goal),true)
  v.tags[0].onload()
  assert.deepEqual(v.calls.map(x=>x[0]),['init','hit','destruct'])
  assert.equal(v.send(goal),false)
})
test('unwritable storage warns and stops active tabs without reloading stale permission',()=>{
  const channel=[]
  const a=visit(entry,{channel,removeFails:true,writeFails:true})
  const b=visit(entry,{channel})
  for (const v of [a,b]) v.tags[0].onload()
  a.revoke()
  for (const v of [a,b]){
    assert.equal(v.warning.hidden,false)
    assert.equal(v.send(goal),false)
    assert.equal(v.calls.at(-1)[0],'destruct')
    assert.equal(v.reloads(),0)
  }
})
