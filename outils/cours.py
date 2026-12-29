#!/usr/bin/env python3
"""Lire et publier les cours de Preps, gardés dans Supabase (jamais dans ce dépôt public).

  python3 outils/cours.py lire cours.json
  python3 outils/cours.py publier cours.json "ce qui a changé"

« lire » écrit les cours en JSON et la version lue dans cours.json.version.
« publier » refuse si quelqu'un a publié entre-temps : relire, refaire la modification, republier.
Jeton : variable PREPS_JETON, ou fichier désigné par PREPS_JETON_FICHIER.
"""
import base64, gzip, hashlib, json, os, sys, urllib.error, urllib.request

URL = os.environ.get('PREPS_SUPABASE_URL', 'https://rbazbsyaiknbmggunngw.supabase.co')
CLE = 'sb_publishable_bWdmIcBFn3dWhrcyjgPLUQ_MlsF-uQo'  # clé publique, sans droit sur les cours
FICHIER = os.environ.get('PREPS_JETON_FICHIER', '/mnt/project-files/plateforme/jeton-cours.txt')


def rpc(fonction, corps):
    jeton = os.environ.get('PREPS_JETON') or open(FICHIER, encoding='utf-8').read()
    r = urllib.request.Request(URL + '/rest/v1/rpc/' + fonction, json.dumps({'p_jeton': jeton.strip(), **corps}).encode(),
                               {'apikey': CLE, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(r, timeout=120) as f:
            return json.load(f)
    except urllib.error.HTTPError as e:
        sys.exit(f'Refusé par Supabase ({e.code}) : ' + e.read().decode(errors='replace')[:400])


def verifier(p):
    assert p.get('format') == 'preps-pack' and p.get('complet') and len(p['chapters']) > 100, 'cours incomplets'
    ids = [c['id'] for c in p['chapters']]
    assert len(ids) == len(set(ids)), 'chapitres en double'
    for c in p['chapters']:
        assert c.get('subject') and c.get('title'), 'chapitre incomplet : ' + c['id']
        for k in ('cards', 'notes', 'quiz'):
            l = [x['id'] for x in c.get(k) or []]
            assert len(l) == len(set(l)), f'{k} en double dans ' + c['id']


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in ('lire', 'publier'):
        sys.exit(__doc__)
    action, chemin = sys.argv[1:3]
    if action == 'lire':
        d = rpc('cours_source', {})
        if not d:
            sys.exit('Aucun cours publié.')
        p = json.loads(gzip.decompress(base64.b64decode(d['contenu'])))
        json.dump(p, open(chemin, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        open(chemin + '.version', 'w').write(d['version'])
        print('Version', d['version'], ':', len(p['chapters']), 'chapitres,', sum(len(c['cards']) for c in p['chapters']), 'cartes')
        return
    p = json.load(open(chemin, encoding='utf-8'))
    verifier(p)
    base = open(chemin + '.version').read().strip() if os.path.exists(chemin + '.version') else None
    brut = json.dumps(p, ensure_ascii=False, separators=(',', ':')).encode()
    version = hashlib.sha256(brut).hexdigest()[:16]
    if version == base:
        sys.exit('Rien à publier : les cours sont identiques.')
    rpc('cours_publier', {'p_base': base, 'p_version': version, 'p_note': ' '.join(sys.argv[3:]),
                          'p_contenu': base64.b64encode(gzip.compress(brut, 9, mtime=0)).decode()})
    open(chemin + '.version', 'w').write(version)
    print('Publié :', version)


main()
