/* Test complet : vraies règles SQL dans un Postgres local, vraie appli dans Chromium.
   node outils/test.js [cours.json]   (sans fichier : cours fictifs) */
const {execFileSync,execSync}=require('child_process'),fs=require('fs'),http=require('http'),path=require('path'),os=require('os'),crypto=require('crypto');
const {chromium}=require('playwright');
const RACINE=path.join(__dirname,'..'),T=fs.mkdtempSync(path.join(os.tmpdir(),'preps-')),PG=execSync('ls -d /usr/lib/postgresql/*/bin').toString().trim().split('\n').pop(),PORT=5499;
fs.chmodSync(T,0o777);
const root=process.getuid()===0,pg=c=>execSync(root?`su postgres -s /bin/bash -c '${c}'`:c,{cwd:T,stdio:'pipe'});
const sql=q=>execFileSync('psql',['-h',T,'-p',PORT,'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-qAt'],{input:q,maxBuffer:1e9,stdio:['pipe','pipe','pipe']}).toString().trim();
const lit=v=>v===null||v===undefined?'null':"'"+String(v).replace(/'/g,"''")+"'";
let n=0;const ok=(c,t)=>{if(!c)throw Error('ÉCHEC : '+t);console.log('✓',t);n++};
const Y='11111111-1111-1111-1111-111111111111',A='22222222-2222-2222-2222-222222222222',N='33333333-3333-3333-3333-333333333333';
const NOMS={[Y]:['Yaya','moi@test.fr'],[A]:['Copain','copain@test.fr'],[N]:['Nouveau','nouveau@test.fr']},JETON='jeton-de-test';
let coupure=false,profil=null,jours=null,hier=null;
function appelRpc(fn,corps,uid){
  const args=Object.entries(corps).map(([k,v])=>`${k} => ${typeof v==='boolean'?v:lit(v&&typeof v==='object'?JSON.stringify(v):v)}`).join(',');
  return sql(`begin;set local role ${uid?'authenticated':'anon'};select set_config('test.uid',${lit(uid||'')},true) \\g /dev/null\nselect public.${fn}(${args});commit;`)}
const serveur=http.createServer((q,r)=>{const u=new URL(q.url,'http://x');let b='';q.on('data',d=>b+=d);q.on('end',()=>{
  const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  const rep=(s,d)=>{r.writeHead(s,{'content-type':'application/json',...cors});r.end(d===undefined?'':JSON.stringify(d))};
  if(q.method==='OPTIONS')return rep(204);
  if(u.pathname.startsWith('/supa/')){if(coupure)return q.destroy();
    const p=u.pathname.slice(5),h=(q.headers.authorization||'').replace('Bearer ',''),uid=NOMS[h]?h:null;
    if(p==='/auth/v1/token'){const m=JSON.parse(b).email,id=Object.keys(NOMS).find(k=>NOMS[k][1]===m);
      return id?rep(200,{access_token:id,refresh_token:id,expires_at:Date.now()/1000+3600,user:{id,email:m,user_metadata:{pseudo:NOMS[id][0]}}}):rep(400,{msg:'invalid login credentials'})}
    if(p.startsWith('/rest/v1/rpc/cours_')){try{const t=appelRpc(p.slice(13),JSON.parse(b||'{}'),uid);
        if(p.endsWith('cours_publier'))return rep(200,t);r.writeHead(200,cors);return r.end(t)}
      catch(e){const m=String(e.stderr||e);return rep(/42501|permission denied|non autorisé|réservé|refusé|requise/.test(m)?403:400,{message:m})}}
    if(p==='/rest/v1/profiles'&&q.method==='POST')profil=JSON.parse(b);
    if(p==='/rest/v1/classement_jours'){if(q.method==='POST'){jours=JSON.parse(b);return rep(201)}return hier?rep(200,hier):rep(404,{})}
    return rep(200,[])}
  const f=path.join(RACINE,u.pathname==='/'?'index.html':u.pathname);
  if(!f.startsWith(RACINE)||!fs.existsSync(f))return rep(404);
  let d=fs.readFileSync(f);if(f.endsWith('.html'))d=d.toString().replace('https://rbazbsyaiknbmggunngw.supabase.co',`http://localhost:${serveur.address().port}/supa`);
  r.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript','.png':'image/png'}[path.extname(f)]||'application/json'});r.end(d)})});
const refuse=f=>{try{f();return false}catch{return true}};
(async()=>{let nav;
  try{
    pg(`${PG}/initdb -D ${T}/d -U postgres -A trust`);pg(`${PG}/pg_ctl -D ${T}/d -o "-p ${PORT} -k ${T} -h \\"\\"" -l ${T}/log -w start`);
    sql(`create role anon nologin;create role authenticated nologin;create schema auth;
      grant usage on schema auth,public to anon,authenticated;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',created_at timestamptz);
      create table public.profiles(id uuid primary key,pseudo text);
      create table public.contenu_partage(id int primary key,data jsonb);create table public.noopy_snapshot(device_id text primary key,user_id uuid,data jsonb not null,updated_at timestamptz default now());
      alter table public.contenu_partage enable row level security;alter table public.noopy_snapshot enable row level security;
      grant all on public.contenu_partage,public.noopy_snapshot to anon,authenticated;insert into public.contenu_partage values(1,'{}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      alter default privileges in schema public grant all on tables to anon,authenticated;
      alter default privileges in schema public grant execute on functions to anon,authenticated;
      insert into auth.users values(${lit(Y)},'moi@test.fr','{}','2026-12-28'),(${lit(A)},'copain@test.fr','{}','2026-12-28'),(${lit(N)},'nouveau@test.fr','{}','2026-12-30');
      insert into public.profiles values(${lit(Y)},'Yaya'),(${lit(A)},'Copain'),(${lit(N)},'Nouveau');`);
    const inst=fs.readFileSync(path.join(RACINE,'supabase/acces-cours.sql'),'utf8').replace(/^--.*$/gm,'').replaceAll(':EMAIL',"'moi@test.fr'").replaceAll(':DATE',"'2026-12-29 18:02:00+00'").replaceAll(':HASH',lit(crypto.createHash('sha256').update(JETON).digest('hex')));
    const codes=fs.readFileSync(path.join(RACINE,'supabase/codes-publication.sql'),'utf8');const cj=fs.readFileSync(path.join(RACINE,'supabase/classement-jours.sql'),'utf8');
    sql(`create table public.user_data(user_id uuid primary key,data jsonb);insert into public.user_data values(${lit(A)},'{"reglages":{"temps":"{\\"2026-12-30\\":6213}"}}')`);
    sql(inst);sql(inst);sql(codes);sql(codes);sql(cj);sql(cj);ok(true,'installation SQL, rejouable');
    /* Publication par l'outil */
    const f=path.join(T,'cours.json'),src=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2])):{format:'preps-pack',version:1,complet:true,extras:[],essais:[{id:'e1',titre:'Essai',texte:'Uno. Dos.',focus:true}],chapters:Array.from({length:120},(_,k)=>({id:'wf-t'+k,subject:['hgg','maths','anglais','cg'][k%4],title:'Chapitre '+k,group:'Dossier',notes:[],quiz:[],cards:[{id:'c1',q:'Question '+k,a:'Réponse '+k}]})).concat(['aa','bb'].map((z,k)=>({id:'hgg-'+z+'-edc',subject:'hgg',title:'Études de cas',group:'Région '+z,order:k,etudes:true,quiz:[],notes:[1,2].map(n=>({id:'e'+n,title:`Étude ${z}${n}`,md:'Texte.'})),cards:[1,2].map(n=>({id:'c'+n,q:'Q'+n,a:'R'+n,fiche:`hgg-${z}-edc/e${n}`,sec:`Étude ${z}${n}`}))})))};
    fs.writeFileSync(f,JSON.stringify(src));
    await new Promise(r=>serveur.listen(0,r));const base=`http://localhost:${serveur.address().port}`;
    const outil=(jeton,...a)=>new Promise(r=>require('child_process').execFile('python3',[path.join(RACINE,'outils/cours.py'),...a],{env:{...process.env,PREPS_JETON:jeton,PREPS_SUPABASE_URL:base+'/supa',NO_PROXY:'localhost',no_proxy:'localhost'}},(e,o,s)=>r({ok:!e,t:o+s})));
    ok(!(await outil('faux','publier',f,'x')).ok,'mauvais jeton : publication refusée');
    let r=await outil(JETON,'publier',f,'test');if(!r.ok)console.log(r.t);ok(r.ok,'bon jeton : cours publiés');
    const g=path.join(T,'autre.json');ok((await outil(JETON,'lire',g)).ok&&JSON.parse(fs.readFileSync(g)).chapters.length===src.chapters.length,'relecture identique');
    fs.writeFileSync(g+'.version','vieille');fs.writeFileSync(g,JSON.stringify({...src,version:2}));
    ok(!(await outil(JETON,'publier',g,'x')).ok,'version dépassée : pas d’écrasement');
    /* Règles côté serveur */
    for(const t of['cours_versions','cours_acces','cours_jetons'])for(const role of['anon','authenticated'])
      ok(refuse(()=>sql(`set role ${role};select * from public.${t}`)),`${role} ne lit pas ${t}`);
    ok(refuse(()=>appelRpc('cours_telecharger',{},null)),'sans compte : téléchargement refusé');
    ok(refuse(()=>appelRpc('cours_telecharger',{},N)),'nouveau compte : téléchargement refusé');
    ok(appelRpc('cours_telecharger',{},A).length>1000,'compte déjà inscrit : téléchargement permis');
    ok(refuse(()=>appelRpc('cours_autoriser',{p_user:N,p_oui:true},N)),'un compte ne peut pas s’autoriser lui-même');
    ok(refuse(()=>appelRpc('cours_autoriser',{p_user:N,p_oui:true},A)),'un ami ne peut autoriser personne');
    ok(refuse(()=>appelRpc('cours_comptes',{},A)),'un ami ne voit pas la liste des comptes');
    ok(refuse(()=>appelRpc('cours_source',{p_jeton:'x'},Y)),'lecture par jeton faux refusée');
    ok(refuse(()=>appelRpc('cours_jeton_ok',{p_jeton:'x'},null)),'fonctions internes fermées');
    const partage=uid=>sql(`begin;set local role ${uid?'authenticated':'anon'};select set_config('test.uid',${lit(uid||'')},true) \\g /dev/null\nselect count(*) from public.contenu_partage;commit;`);
    ok(partage(null)==='0'&&partage(N)==='0'&&partage(A)==='1','contenu partagé : comptes autorisés seulement');
    ok(refuse(()=>sql('set role anon;select * from public.noopy_snapshot'))&&refuse(()=>sql('set role authenticated;select * from public.noopy_snapshot')),'copies pour Noopy fermées au public');
    ok(refuse(()=>appelRpc('cours_instantane',{p_device:'appareil-1',p_data:'{}'},N)),'copie refusée sans accès');
    appelRpc('cours_instantane',{p_device:'appareil-1',p_data:'{}'},A);appelRpc('cours_instantane',{p_device:'appareil-1',p_data:'{"x":1}'},Y);
    ok(sql("select data from public.noopy_snapshot where device_id='appareil-1'")==='{}','copie d’un autre compte non écrasable');
    /* Temps jour par jour */
    ok(sql('select temps from public.classement_jours')==='6213','temps des jours passés repris une seule fois');
    const cjour=(uid,q)=>sql(`begin;set local role ${uid?'authenticated':'anon'};select set_config('test.uid',${lit(uid||'')},true) \\g /dev/null\n${q};commit;`),mettre=(id,t)=>`insert into public.classement_jours values(${lit(id)},current_date,${t}) on conflict(user_id,jour) do update set temps=excluded.temps`;
    cjour(A,mettre(A,60));cjour(A,mettre(A,90));ok(cjour(Y,'select temps from public.classement_jours where jour=current_date')==='90','temps du jour : écrit par son compte, lu par les autres');
    ok(refuse(()=>cjour(Y,mettre(A,5)))&&refuse(()=>cjour(null,'select * from public.classement_jours'))&&refuse(()=>cjour(A,'delete from public.classement_jours')),'temps d’un autre non modifiable, rien sans compte');
    /* Appli */
    nav=await chromium.launch();const erreurs=[];
    const ouvrir=async(ctx)=>{const p=await ctx.newPage();p.on('pageerror',e=>erreurs.push(String(e)));await p.goto(base+'/');await p.waitForTimeout(800);return p};
    const connecter=async(p,mail)=>{await p.evaluate(()=>{nouveauArrivant=false;ls('preps-accueil-fait','1');compteVue()});await p.fill('#cemail',mail);await p.fill('#cmdp','secret1');await p.click('#compteForm .btn')};
    const nb=src.chapters.length,charge=p=>p.waitForFunction(n=>chapters.size>=n,nb,{timeout:60000});
    const c1=await nav.newContext({viewport:{width:390,height:844}}),p1=await ouvrir(c1);
    await p1.evaluate(()=>{nouveauArrivant=false;home()});
    ok(/Connecte-toi pour charger/.test(await p1.innerText('#m'))&&await p1.evaluate(()=>chapters.size)===0,'invité : aucun cours, invitation à se connecter');
    await connecter(p1,'copain@test.fr');await charge(p1);await p1.waitForTimeout(500);ok(true,'compte autorisé : cours chargés');
    ok(await p1.evaluate(()=>essais().length)===src.essais.length,'essais d’espagnol reçus');
    await p1.waitForFunction(()=>navigator.serviceWorker.controller||navigator.serviceWorker.ready.then(()=>true));
    await p1.evaluate(async()=>{const i=tout()[0];await rate(i,2)});
    await p1.evaluate(()=>syncCompte(true));const auj=await p1.evaluate(()=>jour());
    ok(profil&&profil.cartes_jour===1&&profil.serie===1&&profil.serie_jour===auj&&profil.jour===auj&&!('maitrise_focus' in profil),'profil envoyé : cartes du jour et série');
    /* Résultat de la veille */
    await p1.evaluate(()=>ls('preps-temps',JSON.stringify({[jour(1)]:1800,[jour()]:60})));await p1.evaluate(()=>syncCompte(true));
    ok(jours.length===2&&jours.some(x=>x.temps===1800),'temps d’hier et du jour envoyés');
    hier=[{user_id:Y,temps:3600,profiles:{pseudo:'Yaya'}}];await p1.reload();await p1.waitForSelector('#hier.vu');
    ok(await p1.locator('#hier.n2').count()===1&&/2e/.test(await p1.innerText('#hier .place'))&&/À 30 min de Yaya/.test(await p1.innerText('#hier .ecart')),'première ouverture du jour : place d’hier en plein écran');
    await p1.waitForSelector('#hier',{state:'detached',timeout:7000});ok(await p1.evaluate(()=>view==='home'&&!document.querySelector('main').inert),'l’animation se ferme seule sur l’accueil');
    await p1.reload();await p1.waitForTimeout(1500);ok(await p1.locator('#hier').count()===0,'une seule fois par jour');
    await p1.evaluate(()=>stats());await p1.click('[data-hier]');await p1.waitForSelector('#hier.vu');await p1.click('#hier .entrer');await p1.waitForSelector('#hier',{state:'detached'});ok(true,'revoir depuis les Stats, un toucher ferme');
    await p1.evaluate(()=>envoyerInstantane());await p1.waitForTimeout(1500);
    coupure=true;await c1.setOffline(true);await p1.evaluate(()=>localStorage.removeItem('preps-hier-vu'));await p1.reload();await p1.waitForSelector('#hier.vu');
    ok(/30 min/.test(await p1.innerText('#hier .place'))&&!/N°|Classement/.test(await p1.innerText('#hier .texte')),'hors ligne : temps d’hier, sans place inventée');await p1.click('#hier');await p1.waitForTimeout(500);
    ok(await p1.evaluate(()=>chapters.size)>=nb&&await p1.evaluate(()=>prog.size)===1,'hors ligne après fermeture : cours et progression présents');
    await p1.evaluate(()=>home());ok(/Matières/.test(await p1.innerText('#m')),'hors ligne : accueil normal');
    ok(+sql('select count(*) from public.noopy_snapshot')>=2,'copie pour Noopy envoyée par l’appli');
    if(process.env.CAPTURES)await p1.screenshot({path:process.env.CAPTURES+'/accueil.png'});
    coupure=false;await c1.setOffline(false);
    const c2=await nav.newContext({viewport:{width:390,height:844}}),p2=await ouvrir(c2);await connecter(p2,'nouveau@test.fr');await p2.waitForTimeout(1500);await p2.evaluate(()=>home());
    ok(/Demande envoyée/.test(await p2.innerText('#m'))&&await p2.evaluate(()=>chapters.size)===0,'nouveau compte : demande envoyée, aucun cours');
    if(process.env.CAPTURES)await p2.waitForTimeout(900),await p2.screenshot({path:process.env.CAPTURES+'/attente.png'});
    const c3=await nav.newContext({viewport:{width:390,height:844}}),p3=await ouvrir(c3);await connecter(p3,'moi@test.fr');await charge(p3);await p3.waitForTimeout(500);await p3.evaluate(()=>home());
    ok(/1 demande/.test(await p3.innerText('#m')),'propriétaire : demande signalée à l’accueil');
    await p3.evaluate(async()=>{for(const i of all('maths').slice(0,20))await rate(i,2);await syncCompte(true)});
    const vu=await p3.evaluate(()=>{ls('preps-focus','1');const v=Math.round(100*moy(all()));ls('preps-focus','0');return v});
    ok(vu>0&&profil.maitrise_focus===vu,'propriétaire : maîtrise du mode Focus envoyée, égale aux Stats ('+vu+' %)');await p3.evaluate(()=>home());
    /* Choix des decks du mode Focus */
    const etatF=()=>p3.evaluate(()=>({n:tousChs().filter(focusChapitre).length,ch:tousChs('hgg').find(c=>!focusDepart(c)).id})),f0=await etatF();
    await p3.click('[data-decks]');await p3.locator(`.fdos:has([data-fdeck="${f0.ch}"]) summary`).click();await p3.click(`[data-fdeck="${f0.ch}"]`);
    ok((await etatF()).n===f0.n+1&&await p3.getAttribute(`[data-fdeck="${f0.ch}"]`,'aria-checked')==='true','deck ajouté au mode Focus');
    if(process.env.CAPTURES)await p3.waitForTimeout(600),await p3.screenshot({path:process.env.CAPTURES+'/decks.png'});
    await p3.reload();await charge(p3);ok((await etatF()).n===f0.n+1,'choix gardé après fermeture');
    await p3.evaluate(id=>{ls('preps-focus','1');majFocus();chapter(id)},f0.ch);ok(await p3.evaluate(id=>chs('hgg').some(c=>c.id===id),f0.ch),'deck ajouté : visible en mode Focus');
    await p3.click(`[data-fdeck="${f0.ch}"]`);ok((await etatF()).n===f0.n&&/Ajouter au focus/.test(await p3.innerText('#m'))&&await p3.evaluate(id=>!chs('hgg').some(c=>c.id===id),f0.ch),'deck retiré depuis sa page');
    ok(await p3.evaluate(async id=>{const t=Date.now()+5000,v=exporterDonnees();await appliquerDonnees({...v,reglages:{focusDecks:JSON.stringify({[id]:[1,t]})}});const a=focusChapitre(chapters.get(id));await appliquerDonnees({reglages:{focusDecks:JSON.stringify({[id]:[0,1]})}});return a&&focusChapitre(chapters.get(id))&&JSON.parse(exporterDonnees().reglages.focusDecks)[id][0]===1},f0.ch),'choix synchronisés : le plus récent gagne');
    await p3.evaluate(()=>{fixerFocus(Object.keys(choixFocus()),null);ls('preps-focus','0');majFocus();home()});ok((await etatF()).n===f0.n,'retour à la sélection de départ');
    await p3.click('.suite[data-compte]');await p3.waitForSelector(`[data-uid="${N}"][data-acces="1"]`);
    ok(await p3.locator('#accesZone .choix').count()===3,'propriétaire : liste des comptes');
    if(process.env.CAPTURES){await p3.locator('#accesZone').scrollIntoViewIfNeeded();await p3.waitForTimeout(900);await p3.screenshot({path:process.env.CAPTURES+'/acces.png'})}
    await p3.click('#codeCreer');const code=(await p3.inputValue('#codeMessage')).match(/preps_pub_\w{64}/)[0];
    ok((await outil(code,'lire',g)).ok,'code Noopy créé dans l’appli : lecture permise');
    if(process.env.CAPTURES){await p3.locator('#codesZone').scrollIntoViewIfNeeded();await p3.waitForTimeout(600);await p3.screenshot({path:process.env.CAPTURES+'/codes.png'})}
    p3.on('dialog',d=>d.accept());await p3.locator('.choix',{hasText:'Noopy'}).locator('[data-code-retirer]').first().click();await p3.waitForTimeout(700);
    ok(!(await outil(code,'lire',g)).ok&&(await outil(JETON,'lire',g)).ok,'code Noopy retiré : refusé, l’autre code marche encore');
    ok(refuse(()=>appelRpc('cours_code_creer',{p_nom:'x'},A))&&refuse(()=>appelRpc('cours_code_creer',{p_nom:'x'},null))&&refuse(()=>appelRpc('cours_codes',{},A)),'codes : propriétaire seulement');
    await p3.click(`[data-uid="${N}"][data-acces="1"]`);await p3.waitForTimeout(800);
    await p2.click('[data-verifier]');await charge(p2);ok(true,'après accord : le nouveau compte reçoit les cours');
    appelRpc('cours_autoriser',{p_user:N,p_oui:false},Y);ok(refuse(()=>appelRpc('cours_telecharger',{},N)),'accès retiré : téléchargement refusé');
    appelRpc('cours_autoriser',{p_user:Y,p_oui:false},Y);ok(appelRpc('cours_telecharger',{},Y).length>1000,'le propriétaire ne peut pas se bloquer');
    /* Fin d'une étude de cas */
    const finir=async()=>{while(await p3.evaluate(()=>view==='study'&&S.q.length>0))await p3.evaluate(()=>answer(2));await p3.waitForSelector('.done,.score')},vue=()=>p3.evaluate(()=>[view,etudesVue,ctx?.id]);
    const E=await p3.evaluate(()=>{etudesDe('hgg');return[...document.querySelectorAll('[data-et]')].map(x=>x.dataset.et)});
    const reg=E.map(x=>x.split('/')[0]),d=reg.findIndex((x,k)=>reg[k+1]&&reg[k+1]!==x),lancer=async id=>{await p3.click(`[data-et="${id}"]`);await p3.click('.hero [data-study]');await finir()};
    await lancer(E[d]);
    ok((await p3.getAttribute('.suivant','data-study'))==='f:'+E[d+1],'toutes les études : la suivante passe à la région d’après');
    if(process.env.CAPTURES){await p3.waitForTimeout(1500);await p3.screenshot({path:process.env.CAPTURES+'/fin.png'})}
    await p3.click('.suivant');ok(await p3.evaluate(()=>view==='study'&&S.sc)==='f:'+E[d+1],'étude de cas suivante : les cartes s’ouvrent directement');
    await p3.click('[data-quit]');let w=await vue();ok(w[0]==='etude'&&w[2]===E[d+1],'quitter en cours de route : l’étude en cours');
    await p3.evaluate(()=>etudesDe('hgg'));await lancer(E[0]);await p3.click('.suivant');await finir();await p3.click('.acts [data-quit]');w=await vue();ok(w[0]==='etudes'&&w[1]==='hgg','Terminer : page des études de cas');
    if(process.env.CAPTURES){await p3.waitForTimeout(900);await p3.screenshot({path:process.env.CAPTURES+'/liste.png'})}
    await p3.evaluate(k=>etudesDe(k),reg[0]);await lancer(E[d]);ok(await p3.locator('.suivant').count()===0&&/dernière étude/.test(await p3.innerText('#m')),'dernière étude d’un chapitre : annoncée');
    if(process.env.CAPTURES){await p3.waitForTimeout(1500);await p3.screenshot({path:process.env.CAPTURES+'/derniere.png'})}
    await p3.click('.acts [data-quit]');w=await vue();ok(w[0]==='etudes'&&w[1]===reg[0],'Terminer depuis un chapitre : études de ce chapitre');
    const cp=await p3.evaluate(()=>{const c=chs('hgg').find(c=>c.etudes&&c.cards.length);chapter(c.id);return c.id});
    await p3.click(`[data-study="p:0:${cp}"]`);await finir();ok(/Étude de cas suivante/.test(await p3.innerText('.suivant')),'paquet d’études : étude suivante proposée');
    await p3.click('.suivant');await finir();await p3.click('.acts [data-quit]');ok(await p3.evaluate(()=>view==='chapter'&&ctx.ch)===cp,'Terminer depuis les paquets : même chapitre');
    /* Aucun contenu dans la page publique */
    if(process.argv[2]){const page=fs.readFileSync(path.join(RACINE,'index.html'),'utf8');const l=src.chapters.flatMap(c=>c.cards).filter(x=>x.a&&x.a.length>40&&page.includes(x.a)).length;ok(l===0,'aucune carte dans la page publique')}
    ok(!erreurs.length,'aucune erreur dans la page '+erreurs.join(' | '));
    console.log(n+' vérifications réussies');
  }catch(e){console.error(e.stderr?String(e.stderr):e);process.exitCode=1}
  finally{await nav?.close();serveur.close();try{pg(`${PG}/pg_ctl -D ${T}/d -m immediate stop`)}catch{}fs.rmSync(T,{recursive:true,force:true})}
})();
