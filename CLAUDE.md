# Verticy — conventions de travail

PWA clinique (kinésiologie, ostéopathie, podologie) manipulant des **données de santé**.
Toute erreur silencieuse peut produire un rapport faux remis à un patient.

## Dépôt PUBLIC

`sciopraxi-cmyk/biomeca-pwa` est public. Code, historique et fichiers trackés
sont lisibles sans authentification.

- Ne jamais commiter de secret, de jeton, de clé.
- Ne jamais commiter de donnée patient, même de test.
- Les documents stratégiques locaux (roadmap, dossiers HDS, specs commerciales)
  sont exclus via `.git/info/exclude` — jamais via `.gitignore`, qui est tracké
  et divulguerait leurs noms.

### Données de test

- Patient, praticien et bilans **fictifs** uniquement : `praticien@exemple.invalid`,
  téléphone `00 00 00 00 00`, adresse « 1 rue Fictive ».
- **Jamais de donnée réelle dans un test, y compris dans un contrôle d'absence.**
  Un test « le rapport ne doit pas contenir <nom|ville|rue> » publie ces données
  (incident évité le 12/10/2026). Contrôler de façon générique (seules les
  valeurs fictives sont présentes) ; un contrôle nominatif reste hors dépôt.
- Toute fonction réseau, Supabase ou Storage est neutralisée dans les outils de
  test : aucun test n'écrit en production.
- Avant chaque commit : balayage du diff (secrets avec témoins, Stripe/paiement,
  adresses e-mail ajoutées, données réelles du praticien).

## Le proxy RTK réécrit les commandes

Un hook `PreToolUse` déclaré dans `~/.claude/settings.json` fait passer chaque
commande Bash par `rtk hook claude`, qui la **réécrit** :
`npm run lint` devient `rtk lint`, `npx prettier` devient `rtk prettier`.
Ce ne sont pas des emballages transparents mais des substitutions par les
sous-commandes de RTK, avec leur propre formulation de sortie.

**Incident fondateur (27/07/2026)** : un `prettier --check` en échec, code de
retour 2, s'est affiché « Prettier: All files formatted correctly ».
L'erreur avait disparu, le code de retour seul trahissait l'anomalie.

### Règle

Toute commande dont la **sortie ou le code de retour fait preuve** doit être
préfixée par `rtk proxy`, qui exécute la commande réelle sans filtrage :
les filets, `node --check`, `gh run`, `gh pr`, `curl`, et `git show` /
`git diff` / `git log` quand ils servent à vérifier un SHA ou un message.

`rtk git` n'est PAS équivalent à `rtk proxy git`.

Le proxy reste utile et sans risque sur les commandes d'orientation
(`ls`, `git status`, survol de `git log`).

### Jamais de pipe avant la lecture du code de sortie

`cmd | tail -3; echo "exit=$?"` affiche le code de `tail`, pas celui de `cmd`.
C'est le mécanisme exact qui a masqué l'échec ci-dessus.

Forme correcte :

    rtk proxy npm test > /tmp/test.txt 2>&1; EX=$?
    tail -5 /tmp/test.txt

Même piège avec `cut`, `grep` ou tout autre filtre placé après le `|`.

### Un fichier vide ne prouve rien — un motif non éprouvé non plus

**Incident du 10/10/2026** : `rtk proxy git diff main...HEAD -- index.html js css > fichier`
a produit un fichier VIDE alors que le diff existait (479 lignes avec
`/usr/bin/git`). Le diff complet passé par le proxy, lui, était correct.
Un contrôle Stripe a failli conclure « 0 occurrence » sur ce fichier vide.

Pour tout diff ou extraction qui fait preuve et qui est redirigé vers un
fichier : `/usr/bin/git`, taille vérifiée (`/usr/bin/wc -c`), et un **témoin** —
un motif qu'on sait présent dans le même fichier. Un « 0 » sur un fichier vide
ne prouve rien.

    /usr/bin/git diff main...HEAD -- index.html > /tmp/d.txt; EX=$?
    /usr/bin/wc -c < /tmp/d.txt
    /usr/bin/grep -c 'motif-temoin' /tmp/d.txt

Un contrôle d'**absence** exige aussi un **témoin du motif** : appliquer le motif
exact à une ligne qu'on sait le contenir (il doit la trouver). Un motif mal
écrit (parenthèse attendue, `\b` non géré…) rend « 0 occurrence » partout.
`grep` qui rend **2** signale une erreur (fichier absent, nom accentué mal lu) :
ce n'est ni « trouvé » ni « absent ».

Sous zsh, une variable qui contient plusieurs chemins n'est pas découpée :
`prettier --check $F` reçoit UN seul argument. Écrire `${=F}`.
Même chose pour `set -- $n` : écrire `set -- ${=n}`.

Sous macOS, `cat` est `/bin/cat` (pas `/usr/bin/cat`, qui n'existe pas) :
un témoin à 0 l'a révélé, le fichier assemblé n'avait inclus que le diff.

Suppression sur variable : `rm -rf "${S:?}/${d:?}"` — la commande échoue au lieu
de viser la racine si la variable est vide.

## Méthode de preuve (toute modification de l'application)

1. **Lecture seule d'abord** : inventaire, cause, mesure ; arrêt pour arbitrage.
2. **Simulation sur copie** (`git archive`) avant toute écriture dans le dépôt ;
   le dépôt modifié doit être identique à la simulation (`cmp`).
3. **Remplacements par position**, comptes exacts avant et après — jamais de
   recherche-remplacement globale.
4. **Tests rouges sur `main`** (copie exacte vérifiée par `cmp`), uniquement par
   `AssertionError`. Les tests de gel et de structure passent sur `main`.
5. **Références figées générées depuis `main`**, une seule fois, jamais
   régénérées pour faire passer un test.
6. **Sabotages hors dépôt** (`verticy-sauvegardes-locales/sabotages`), rejoués
   avec le rapporteur JSON : seuls les tests de la cible tombent, toutes leurs
   erreurs sont des `AssertionError`, sources restaurées et vérifiées par `cmp`.
   Un sabotage sans effet réel est écarté et remplacé, jamais compté. Toutes
   les listes antérieures sont rejouées à chaque lot.
7. **ESLint comparé à `main` message par message** (aucun avertissement nouveau).
8. Si un test déjà livré change de verdict, ou si une référence existante
   devrait être régénérée : **arrêt et signalement**, jamais d'ajustement
   silencieux.
9. **Un « 0 » d'exécution exige un témoin de fin de chemin** : un scénario « aucune
   écriture » doit aussi prouver qu'il est allé jusqu'au bout (fonction appelée
   en dernier, `print()` de l'iframe, clic du lien). Un chemin interrompu tôt
   (contrôle d'accès, alerte, élément absent) rend « 0 écriture » sans rien
   prouver. Le harnais `tests/helpers/harnais-sauvegardes.mjs` note chaque
   bouchon appelé par son nom pour cela.
10. **L'exécution ne voit pas derrière un bouchon** : la compléter par la lecture
    statique `tests/helpers/fermeture-appels.mjs` (analyseur de `typescript`,
    déjà déclaré), qui suit tous les appels atteignables depuis un point
    d'entrée. C'est elle qui a trouvé l'écriture cachée du rapport Posturo
    (`_doBuildRapport` → `nav('pg-rapport-posturo')` → `savePosturoBilan`).
    L'outil lui-même se prouve par témoins injectés sur une copie hors dépôt
    (`BIOMECA_SRC`) : écriture directe, `supa.from(…).upsert`, `window.supa`,
    `localStorage.setItem`, appel indirect par une fonction intermédiaire.
11. **Un rouge sur `main` doit venir du comportement, pas du harnais** : si un
    espion remplace la fonction qui, sur `main`, faisait le travail mesuré, le
    test échoue pour une mauvaise raison (#277 : `saveBilanSilent` espionnée ne
    balayait plus le DOM). Rendre la chaîne réelle, puis justifier chaque rouge
    sur `main` par la différence de comportement qu'il prouve.

## Filets avant toute PR

Une seule commande, chaque code de retour capturé juste après sa commande,
tableau récapitulatif à la fin :

    rtk proxy npx prettier --check ${=F}      > /tmp/f1.txt 2>&1; EX1=$?
    rtk proxy npm run lint                    > /tmp/f2.txt 2>&1; EX2=$?
    rtk proxy npm test                        > /tmp/f3.txt 2>&1; EX3=$?
    rtk proxy npm run typecheck               > /tmp/f4.txt 2>&1; EX4=$?
    rtk proxy node --check js/biomeca.js      > /tmp/f5.txt 2>&1; EX5=$?
    rtk proxy npm run format:check            > /tmp/f6.txt 2>&1; EX6=$?
    rtk proxy node --check eslint.config.js   > /tmp/f7.txt 2>&1; EX7=$?
    rtk proxy node --check service-worker.js  > /tmp/f8.txt 2>&1; EX8=$?
    rtk proxy node --check js/landing.js      > /tmp/f9.txt 2>&1; EX9=$?
    /usr/bin/git diff --quiet HEAD -- tests/golden/resultats-279.json;      EX10=$?
    /usr/bin/git diff --quiet HEAD -- tests/golden/non-regression-1b.json;  EX11=$?

Attendu : GLOBAL=0, 0 erreur ESLint (les avertissements sont une dette connue),
1007 tests au vert, `tsc` muet.

**La CI GitHub est la référence, pas la sortie locale.** Elle exécute les mêmes
filets sur des runners neufs, hors de portée du proxy.

## Boucle de livraison

1. Branche dédiée — jamais de commit direct sur `main`
2. Modifications + filets verts
3. Bump `CACHE_VERSION` dans `service-worker.js` **dès que `index.html`, `js/`
   ou `css/` change** — la CI le refuse sinon
4. Commit local, **captures du praticien sur localhost** (patient fictif), puis
   seulement push et PR, CI verte. Aucune capture ni donnée réelle dans la PR.
5. Vérifier la garde `CACHE_VERSION` sur le run **`pull_request`** — celui du
   push ne l'exécute pas (`if: github.event_name == 'pull_request'`). La preuve
   est la **vraie ligne de sortie** (« ✓ CACHE_VERSION bump detected »), pas le
   texte du script qui apparaît aussi dans le journal.
6. Squash-merge verrouillé (`gh pr merge --squash --match-head-commit <SHA>`),
   suppression de branche, retour sur `main`, `pull --ff-only`
7. Vérifier que le run Pages cible le SHA post-fusion — comparaison par `cmp`,
   pas à l'œil
8. `curl` sur la prod pour confirmer la version servie, fichiers servis
   identiques à `main` par `cmp`

## Thème clair et couleurs

- Une page porte `page-claire` ⇒ `_appliquerTheme()` pose `body.theme-clair` :
  elle s'affiche **toujours** en clair. Il n'existe aucun réglage de thème.
  Depuis v167, toutes les pages `class="page"` d'`index.html` sont claires.
- **Aucune valeur de couleur nouvelle** : réutiliser les variables existantes
  (`--txt`, `--mut`, `--bord`, `--red`, `--verticy-bleu`, `--pedicurie-encre`,
  `--pedicurie-btn`, `--podo-encre`, `--posturo-encre`…), dont l'existence est
  prouvée par `grep` avant usage.
- Contraste ≥ 4,5:1, mesuré par `tests/helpers/fenetres-claires.mjs` (cascade,
  règles à identifiant et d'attribut, `!important`, variables locales).
- **Une couleur qui porte un sens clinique** (grade de risque, norme / hors
  norme, « rechargement échoué ») ne se modifie **jamais** dans un lot
  d'apparence : lot clinique dédié, validé par le praticien ; ses valeurs sont
  figées par test en attendant.
- Une classe partagée entre bilans (ex. `.sport-block-title.c-orange`, utilisée
  par Sport et Pédicurie) se surcharge par une **règle limitée à la page**
  (`#pg-pedicurie …`), jamais en modifiant la règle globale.

## Interdits absolus

- **Ne jamais modifier une URL de Payment Link Stripe** sans validation explicite.
- **Générer un rapport ne doit JAMAIS déclencher une sauvegarde** (risque de
  saturation du localStorage — incident du 25/07/2026).
  - Tenu depuis #277 : un rapport, une impression ou une synthèse lit l'état
    courant par une **capture EN MÉMOIRE** (`_capturerBilanSportEnMemoire` /
    `_capturerBilanPosturoEnMemoire`), sans migration, sans `savePatients`, sans
    remettre `_userDirty` à faux. Il attend la fin d'une sauvegarde en cours,
    dans la limite de 15 s, puis affiche la mention rouge « Images en cours
    d'envoi ». `nav` vers `pg-rapport` ou `pg-rapport-posturo` capture
    seulement ; toute autre destination garde capture + sauvegarde (#116).
    Garanti par `tests/sauvegardes-rapport-277.test.mjs`.
- **Ne jamais supprimer une clé `...Path`** sur le seul constat d'un canvas vide :
  la dataURL est retirée après upload vers Storage, un canvas vide ne prouve rien.
- **Aucune purge automatique** de données suspectes sur heuristique. Un fantôme
  persisté est indiscernable d'une saisie légitime. Prévention pour les nouveaux
  bilans, neutralité pour les anciens, nettoyage manuel.
- `contact@verticy.fr` est l'`ADMIN_EMAIL` fonctionnel (bascule #229-C validée
  le 10/08/2026) — ne jamais le remplacer. Il vit à DEUX endroits qui doivent
  rester alignés : `VERTICY_ADMIN_EMAIL` (js/biomeca.js) et `ADMIN_EMAIL`
  (supabase/functions/admin-users/index.ts, la vérification qui fait foi) —
  tout changement exige le redéploiement de la fonction Edge dans la même
  fenêtre.
- L'identifiant `imgjs-logo-sciopraxi` et le fichier `logo-sciopraxi.png` sont
  fonctionnels — ne jamais les renommer.
- **Ne jamais ajouter de dépendance** (`npm install`) sans accord explicite :
  elle modifie `package.json` et `package-lock.json` d'un dépôt public.

## Pièges connus

- **Comptes de `var()` de `palette-bilans.test.mjs`** : changer la couleur d'un
  bouton de la zone `#257 ZONE` déplace des `var()` entre familles et fait
  tomber le test 3. Si le déplacement est voulu, ajuster `COMPTES_ATTENDUS`
  en commentant le lot (total inchangé), jamais le contourner.
- **Miroirs de la synchro et du hit-test** : `_retirerCollisionsId` (bloc
  `#245 GARDE`) et `findMarkerAt` (bloc `#244 HITTEST`) de `js/biomeca.js` ont un
  miroir dans `js/bilan-sync-guard.mjs` / `js/calc.mjs`, comparé par test
  différentiel. Modifier `js/biomeca.js` d'abord.
- **Comptes sans abonnement Stripe** : `admin_gratuit` et `partenaire_podaxia`
  n'ont ni résiliation ni renouvellement (`_engagementHorsStripe`) ; ne jamais
  leur ouvrir le portail de facturation.
- **Profils inversés** : `assets/morpho-profil-gauche.png` est en réalité un
  profil DROIT. Corriger par les **libellés**, jamais par les images ni les clés.
- **Service worker tenace** : désinscrire un SW ne prend effet qu'une fois tous
  les onglets contrôlés fermés. Utiliser « Contourner pour le réseau » dans les
  outils de développement. **Ne jamais toucher à « Effacer les données du site »**,
  qui viderait le localStorage — donc tous les patients.
- **Remplacements globaux** : jamais de recherche-remplacement sur un identifiant
  court. Un `155` → `150` a failli transformer la couleur `#155724` en `#150724`.
  Supprimer par position, vérifier les comptes avant et après.
- **Distinction clinique** dans les rapports : « jamais dessiné » (silencieux) et
  « existe mais rechargement échoué » (mention rouge visible) ne doivent jamais se
  ressembler. Un rapport amputé ne doit pas avoir l'air normal.
- **Fenêtre de migration** : pendant une sauvegarde, `migratePhotoEntry` retire
  de l'objet en mémoire chaque dataURL déjà envoyée (Path posé) jusqu'à la
  restauration qui suit `savePatients`. Une lecture faite dans cette fenêtre
  voit un bilan amputé de ses images. Les sauvegardes ouvrent une fenêtre
  (`_ouvrirFenetreSauvegarde`, fermée dans un `finally`) ; la capture d'un
  rapport l'attend, **au plus 15 s** (aucun envoi Storage n'a de délai
  d'expiration), puis construit le rapport sous une mention ROUGE « Images en
  cours d'envoi ». Le rapport Posturo lit une **copie** prise au départ, jamais
  l'objet vivant.
- **Aucun appel réseau n'a de délai d'expiration** (`fetch` sans
  `AbortController` dans `authFetch` et `uploadPhotoBase64`) : toute attente
  d'un envoi doit être bornée.
- **Rapports Pédicurie et Podopédiatrie** : rendus dans un iframe `srcdoc` avec
  leur propre feuille ; le thème de l'application ne les atteint pas. Leur HTML
  est gelé (`tests/golden/rapports-pedicurie-podo-268.json`, données fictives,
  horloge fixe).
- **Fonctions de bascule d'onglets** (`showPedicurieSection`,
  `showPodopediatrieSection`) : elles repeignent les onglets en dur à chaque clic ;
  toute couleur d'onglet se change aussi dans le script, pas seulement dans le
  balisage.

## Mannequin postural 3D — acquis (PR #351) et module 3D à venir (plan de semelle)

Le **mannequin postural 3D** (curseurs cliniques au lieu des silhouettes dessinées) est livré dans le bilan postural,
onglet Morphostatique, en 1re position de la section. Le **plan de semelle 3D** avec export STL reste à faire ; sa
spécification est **locale**, exclue via `.git/info/exclude` : ne jamais la commiter, la déplacer ni la citer dans un fichier tracké.

**Mannequin — ce qui existe**

- **Code** : `js/mannequin3d/` (`parametres.js` curseurs + pose + tableaux types ; `moteur.js` Three.js, squelette, repères ;
  `ui.js` interface ; `dictee.js` dictée libre ; `mecanismes.js` + `mecanismes-data.js` règles de mécanismes lésionnels).
  Intégration dans `js/biomeca.js` : bloc `#m3d-posturo` (fonction `_m3dPosturoInit`), section « Mannequin 3D » du rapport
  (4 vues avec repères, écarts, hypothèses cochées). Données enregistrées dans `bilanDataPosturo.mannequin3d`
  (`{sexe, peau, valeurs, retenues}`, une centaine d'octets). Les anciennes silhouettes sont conservées masquées et réapparaissent si un dessin existe.
- **Assets** : `assets/vendor/three/` (Three.js MIT, auto-hébergé), `assets/mannequin/{homme,femme}.glb.gz` (≈ 4,5 Mo chacun,
  chargés à la demande, jamais précachés) ; 6 modèles d'enfant du même poids (seul celui qui sert est téléchargé). Générés par `scripts/mannequin/` (Blender + MPFB hors dépôt, `/root/outils/mannequin`) ;
  `scripts/mannequin/gen_meca.py` produit `mecanismes-data.js` depuis le document de règles (à régénérer, ne pas éditer à la main).
- **Sport et podopédiatrie** (PR en cours) : même module, blocs `#m3d-sport` (ssec-1) et `#m3d-podo` (onglet Morphostatique,
  `pdpsec-3`), insérés en tête de la carte par `_m3dMonterBloc` (biomeca.js) ; valeurs dans `bilanData.mannequin3d` et
  `bilanDataPodopediatrie.mannequin3d`. Podopédiatrie : mannequin ENFANT par période (II, III, IV ; `{garcon,fille}_pII…IV.glb.gz`,
  génération dans `scripts/mannequin/README.md`). Mécanismes lésionnels pour l'adulte, le sport et la période IV seulement
  (règles de l'adulte ; genu valgum physiologique avant 6 ans). Rapports : `_m3dRapportHTML` (section Mannequin 3D en tête de la
  Morphostatique ; podo : `_resolvePodoRapportImages` → `visuals.m3d`).
- **Mécanismes lésionnels** : 51 règles (R01–R51), références vérifiées une à une ; R49–R51 = expertise SCIOPRAXI, sans source.
  Hypothèses jamais un diagnostic ; le praticien coche celles à inclure au rapport. Les seuils d'activation lisent les seuils du
  cabinet (`POSTURE_THRESHOLDS`, Paramètres) quand un équivalent existe (champ `s` des conditions), sinon les défauts du logiciel.
- **Dictée** : propositions à valider, jamais appliquées d'office ; transcription = celle du navigateur (Whisper local ou IA
  hébergée HDS : décision en attente, aucune donnée de santé hors hébergeur certifié).

**Pièges appris**

- **Versions** : un bump = `CACHE_VERSION` (service-worker.js) + `BUILD` (parametres.js) + `APP_BUILD` (biomeca.js) + suffixes
  `?v=` de TOUS les imports relatifs de `js/mannequin3d/*.js` et du `.glb.gz` + `tests/portail-apercu-praticien.test.mjs` + libellé
  de `tests/e2e/mannequin3d.spec.ts`. Sans `?v=`, un navigateur mélange d'anciens et de nouveaux modules (« does not provide an export »).
  Un test impose l'accord des numéros ; « Mon compte » affiche la version du code chargé ; un bandeau propose d'actualiser.
- **CSP** : GLTFLoader lit les textures par `fetch(blob:)`, bloqué par `connect-src` ; le moteur masque `createImageBitmap` pendant
  `parse()` pour passer par TextureLoader. Toujours tester dans l'application réelle (E2E Playwright), pas sur un banc sans CSP.
- **Service worker** : les `.js`/`.css` passent en network-first avec `cache:'no-cache'` (le cache HTTP servait d'anciens modules).
  Aperçu : `/root/projets/VERTICY/apercu_serveur.py` (Cache-Control no-cache, port 8080, `background=true`).
- **E2E** : `patients` et `ouvrirBilanPosturo` sont des variables de script, pas des propriétés de `window` (`eval('patients')`).
  Toute spec qui crée un patient fictif le supprime (✕ de la liste) ; relire la liste après coup.
- **Prettier** réécrit les tableaux/imports sur plusieurs lignes : un `str.replace` Python sur du code déjà formaté échoue en silence.
  `assert old in s` avant d'écrire, puis relancer l'E2E.
- **Convention** : côtés = côtés du PATIENT ; x = gauche du patient, y = haut, z = devant ; bascule + = côté droit plus haut.

Règles communes à tout module 3D :

- **Isolement** : un dossier par module (`js/semelle3d/`, `js/mannequin3d/`), modules séparés, **import dynamique** à l'ouverture
  (une petite intégration dans `js/biomeca.js`, rien dans `index.html`). Le chargement des autres bilans ne doit pas changer.
- **Dépendances** (`three`, `OrbitControls`, `STLExporter`, `GLTFLoader`, `three-mesh-bvh`,
  `meshoptimizer`, `manifold-3d`…) : chacune est un ajout soumis à **accord explicite**
  (version exacte, licence, taille). Auto-hébergées sous `assets/vendor/` comme pdf.js
  (CSP : aucun CDN), chargées à la demande, **jamais** dans `PRECACHE_URLS` par défaut.
- **Calcul lourd en Web Worker** (carte de hauteur, maillage, rasterisation) : le fil
  principal ne bloque jamais, même sur un scan dense.
- **Fonctions de calcul pures et testées** ; un STL produit est **relu par un test**
  (maillage fermé, aucune arête libre, normales cohérentes), pas jugé à l'œil.
- **Reprise des bilans existants** : les anciens dessins (silhouettes, plans de semelle)
  restent lisibles et affichés tels quels. Aucune conversion ni purge automatique.
- **Côtés** : convention déclarée une seule fois — la droite du patient est à gauche de
  l'écran en vue de face. Piège des profils inversés : corriger par les libellés.
- **Rendus pour les rapports et les comparateurs** : vues figées en **projection
  orthographique**, même échelle pour toutes les vues (la perspective fabrique de fausses
  asymétries). Les valeurs des curseurs sont enregistrées comme **données**, pas comme image.
- **Valeurs proposées, jamais imposées** : compensations automatiques et réglages issus de
  la dictée s'affichent en suggestion et exigent la validation du praticien. Rien n'entre
  silencieusement dans un bilan.
- **Fichiers de modélisation** (`.mhm`, `.blend`, scans bruts) : hors du dépôt. Seul l'asset
  exporté (glTF) entre dans `assets/`, avec sa licence vérifiée (CC0 pour les corps
  MakeHuman/MPFB). **Ne jamais copier de code MPFB (GPL)** dans Verticy.
- **Scans importés** : formats ouverts (STL, OBJ, PLY), lecture indépendante de la marque du
  scanner ; **contrôle d'échelle obligatoire** à l'import (un scanner grand public n'est pas
  un dispositif médical). Un scan pèse 20 à 80 Mo : rétention et compression décidées avant
  le stockage, chiffrement HDS compris.
- **PDF** : Verticy n'a pas de génération PDF côté serveur ; les sorties passent par
  l'impression navigateur comme les autres rapports.
- **Exception volontaire de `pg-capture`** (décision #279 étape 4) : quitter `pg-capture`
  écrit le brouillon du test cinématique en cours (`_ecrireBrouillonMaintenant`) **y compris
  vers le rapport écrit**, alors que `nav` vers `pg-rapport` / `pg-rapport-posturo` ne fait
  sinon qu'une capture sans écriture (A1). C'est voulu : le déclencheur est la navigation, et
  le brouillon ne doit pas se perdre. **Ne pas la « corriger »** pour aligner `nav` sur A1.
- **Marqueur « non synchronisé » (A2)** : au démarrage la mémoire vient du **cloud** ; le
  stockage local n'est relu qu'en repli. Une écriture locale seule serait donc perdue. Chaque
  écriture locale pose `bm4-nonsync:<uid>` = `{ seq, t, base }` (`base` = `updated_at` du
  dernier état cloud connu). Posé par `savePatients`, `_ecrireLocalAvantEnvoi` et
  `_marquerNonSynchronise` ; effacé par `_confirmerSyncCloud` seulement si aucune écriture
  plus récente (`seq`) n'attend. Règle de reprise (`_recupererSaisieNonSynchronisee`) : la
  saisie locale est reprise **uniquement si** le cloud est resté à `base` et que le local n'est
  pas plus pauvre ; sinon elle est gardée dans `bm4-recuperation:<uid>:<t>`, **jamais
  appliquée, jamais supprimée** (ne pas ajouter de nettoyage automatique).
- **Indicateur d'état de sauvegarde (A2)** : 5 états globaux — `dirty`, `saving`, `saved`,
  `pending` (écrit ici, serveur non confirmé), `failed`. Alimenté par `_etatApresLocal`
  (résultat de `savePatients`) et `_etatApresCloud` (résultat de `saveToSupabase`) via
  `_etatSauvegarde`. Le `<span class="etat-sauv">` est **inséré par le script**
  (`_installerIndicateursEtat`) avant chaque bouton « Sauvegarder », **jamais écrit dans le
  HTML ni dans le gabarit Posturo** : les tests de structure #268 figent ces pages. Posturo
  étant généré après coup, l'insertion est rappelée à chaque rendu.
- **Bandeaux et alerte de stockage (A2)** : `#stockage-banner` (stockage local plein, reste
  affiché tant que les écritures échouent) et `#photo-envoi-banner` (échec d'envoi d'une
  photo, appelé par `uploadPhotoBase64`) ; l'alerte de stockage est **unique par incident**
  (`_stockageIncident`, levé par le premier enregistrement réussi). Les galeries affichent
  « photo non rechargée » + Réessayer au lieu d'un « chargement… » infini.
- **Harnais de test qui extraient des fonctions par leur nom** : les tests de `savePatients` /
  `saveToSupabase` (`synchro-dataurl-269`, `nb-tests-mesures-279`, `a2-*`) construisent leur
  code en extrayant des fonctions de `js/biomeca.js` **par nom**. Une fonction nouvelle
  appelée par une fonction extraite doit être **ajoutée à la liste du harnais** (sinon
  `ReferenceError` dans le test, pas dans l'application). Pour un appel optionnel, la forme
  `typeof f === 'function'` protège les autres harnais ; ne jamais retirer une assertion pour
  faire passer un test.

## Mode domicile et hors connexion — acquis (PR #287)

- **Deux niveaux** : la case « Mode domicile » (réglage par appareil et par compte,
  `bm4-mode-domicile:<uid>`, activable avec du réseau seulement) et le **passage automatique**
  hors connexion (`_reseauPerdu`, événement `offline`, exception de requête, sonde de 15 s).
  `_modeSansVerrou()` = l'un ou l'autre : plus de verrouillage par inactivité, bandeaux **bleus**
  (`_horsConnexion()`), jamais rouges. Le rouge reste réservé à une vraie panne avec réseau.
- **Un échec de requête n'est reconnu comme perte de réseau que s'il est une exception**
  (`_estErreurReseau`), jamais sur un statut HTTP.
- **Session et abonnement gardés 7 jours** : `bm4-session-hc` (jeton) et `bm4-acces-cache:<uid>`.
  La copie de session n'existe que si le mode domicile est coché ou pendant une coupure ; effacée
  à la déconnexion (`clearPwaSession`) et à 7 jours. Ne jamais appliquer le cache d'un autre compte.
- **Photos en attente** : `_jsonPatientsLocal` remplace toute image `data:image` de plus de 20 Ko par
  une référence `idb:<empreinte>` dans la copie locale (mémoire inchangée), rangée dans IndexedDB
  (`verticy-photos`, v2 : `p` en attente, `v` consultées, `m` métadonnées). Toute écriture de
  `bm4-patients:<uid>` doit passer par `_jsonPatientsLocal` puis `_ecrirePhotosIdb`, **sauf à la
  fermeture d'onglet** (écriture directe, une écriture asynchrone serait coupée). Au chargement,
  `_rehydraterPhotosIdb` remet les images ; si le coffre est injoignable, les références sont
  **conservées**, jamais supprimées.
- **Ouverture d'IndexedDB : toujours bornée** (2 s, pas d'insistance pendant 30 s,
  `onversionchange` libère). Un autre onglet resté sur une ancienne version bloque sinon la mise à
  jour de la base et fige l'ouverture d'un bilan hors connexion.
- **Renvoi au retour du réseau** (`_renvoyerApresReconnexion`) : relit l'abonnement, envoie les
  photos de **tous** les patients (`_envoyerPhotosEnAttente`, pas seulement la page ouverte), puis
  `saveToSupabase`. Une photo n'est retirée que quand son chemin Storage est posé.
- **Photos déjà envoyées consultables hors connexion** : mode domicile seulement, 200 Mo,
  éviction des moins récemment lues, **purge à la déconnexion et à la désactivation du mode**
  (poste partagé : aucune photo de patient ne doit rester). Lecture bornée à 5 s.
- **Service worker** : les requêtes `/rest/v1/` et `/auth/v1/` de Supabase ne passent **jamais** par le
  cache (une réponse périmée hors connexion serait prise pour l'état du serveur et pourrait être
  réécrite par-dessus des données plus récentes). Le **précache en échec fait échouer
  l'installation** (pas de `.catch`), sinon une version à cache vide reste « en attente » et
  l'ancien code continue de tourner. `staleWhileRevalidate` rend `Response.error()`, jamais
  `undefined`. « Mon compte » affiche la version exécutée (`_afficherVersionApp`).
- **Méthode de test** : sur un localhost passant par un tunnel, couper le wifi coupe aussi le tunnel.
  Simuler avec F12 → Réseau → Hors connexion, **F5 et non Ctrl+Maj+R**, case « Contourner pour le
  réseau » décochée. Ne jamais lancer de test automatique sur le compte du praticien ; les essais
  automatisés créent un patient fictif qu'il faut supprimer (et vérifier : 0 patient).
- **Onglet « Mode domicile »** (`#domicile-onglet`) : créé par le script, en bas à gauche, jamais
  écrit dans le HTML (les structures de « Mon compte » sont figées par les tests #268).

## Ordonnances du podologue — acquis (PR #289)

- **Stockage dans le blob existant** : `patient.ordonnances` (copie figée du praticien, sans
  SIRET ni IBAN, et du patient) et `praticien.modelesOrdonnance`. Aucune table, aucun réseau,
  aucun envoi (HDS non migré). Écriture uniquement par `savePatients` / `savePraticiens`,
  jamais en `localStorage` direct.
- **Signature et tampon** : `praticien.signature` (`data:image` PNG/JPEG/WebP, 400×200 max),
  relue à l'affichage, **jamais copiée dans l'ordonnance**. Seule une valeur `data:image` est
  acceptée (sinon ignorée).
- **Les alertes sont des avertissements, jamais des blocages** : la liste réglementaire des
  prescriptions du podologue (art. R4322-1 CSP, arrêté du 30/07/2008) n'a pas été lue en texte
  intégral. Seul un RPPS/ADELI absent bloque l'enregistrement.
- **Menu « Ajouter à l'ordonnance »** : `ORDO_CATEGORIES[type].produits` est une liste fournie
  par le praticien, à ne pas modifier sans son accord. Modèles de départ non intégrés : une
  liste de 6 à 8 est à lui soumettre avant ajout.
- **Piège** : `palette-bilans.test.mjs` (`COMPTES_ATTENDUS` var() et `PAGES_CLAIRES`) bouge
  quand on ajoute un bouton ou une page.

## Traçabilité de stérilisation — acquis (PR #291)

- **Stockage dans le blob existant** : `praticien.sterilisation` (`{appareils, sets, cycles,
maintenance, dernierNumero}`) et `patient.soinsSterilisation` (`{id, date, sachets[],
registrePratId, note}`). Aucune table, aucun réseau, aucun envoi (HDS non migré).
  Écriture uniquement par `savePraticiens` / `savePatients`.
- **Numérotation** des cycles continue (`dernierNumero`), sachets `C0001-01`. Un sachet lié
  à un soin ne peut pas être retiré de son cycle.
- **Les alertes sont des avertissements (`confirm`), jamais des blocages** ; seuls la date
  et l'appareil manquants bloquent. Délais de rappel (Bowie-Dick 7 j, contrôle 365 j, état
  stérile 60 j) = valeurs par défaut modifiables, à confirmer avec la notice du fabricant.
  Les textes officiels (R5211-5 et R5212-25 CSP, circulaire DGS/DHOS 138 du 14/03/2001)
  n'ont pas été lus en intégral ; source consultée : onpp.fr (traçabilité de la
  stérilisation et de la maintenance).
- **Export CSV** : toute cellule commençant par `=`, `+`, `-` ou `@` est neutralisée par une
  apostrophe. **Impression** : aucune garde d'abonnement, aucun nom de patient dans le registre.
- **Abonnement terminé / compte non conforme** : création bloquée (`create_sterilisation`),
  consultation, impression et export restent libres.
- **Harnais** : `tests/sterilisation.test.mjs` extrait de `js/biomeca.js` la section
  « Traçabilité de stérilisation » (début et fin par repères) ; toute fonction ajoutée dans
  la section est reprise automatiquement. Ne pas déplacer les repères.
- **Piège** : `palette-bilans.test.mjs` (`COMPTES_ATTENDUS` : `--mut` 15, `--card` 10,
  `--bord` 9 ; `PAGES_CLAIRES` contient `pg-sterilisation`) bouge quand on ajoute un
  bouton ou une page.
- **Test navigateur sur le VPS** : Chromium de `/opt/playwright` (`--no-sandbox`) avec
  playwright du dépôt et `python3 -m http.server 8080` ; session simulée (`pwaUser`,
  `praticiens`, `patients`, `_dataLoaded`, masquer `#pwa-login`, afficher `#biomeca-app`).

## Agenda, Doctolib et marque — acquis (PR #293)

- **Doctolib : import manuel seulement.** Pas d'extension (les CGU soumettent toute
  extraction automatisée à accord). On importe l'export officiel « Historique de RDV »
  (CSV), en **lecture seule** (`praticien.agendaDoctolib`). Si un partenariat est accordé,
  une API pourra être étudiée ; pas avant.
- **Confidentialité de l'agenda** : la grille affiche des **initiales partout** (Doctolib,
  Google, événements liés) ; nom complet et téléphone **seulement dans la fenêtre de
  détail**. Un événement lié à un patient (`praticien.agendaLiens`) n'envoie à Google que
  les **initiales + le motif**, jamais le nom complet.
- **Couleurs par compte** : `praticien.agendaCouleurs` (Google, Apple, Doctolib).
  Le téléphone est cliquable (`tel:`), y compris pour Doctolib.
- **Échec Google** : bandeau avec la raison et un bouton « Reconnecter ». Cause probable
  des échecs répétés : application OAuth en mode « Testing » (autorisation de 7 jours),
  à publier ; la vérification Google sera nécessaire avant ouverture à tous (scope
  sensible `calendar.events`).
- **Marque** : logo « by Sciopraxi » (`assets/by-sciopraxi.png`), nettement plus petit que
  Verticy, sous le logo Verticy sur les écrans de connexion, l'en-tête de l'app,
  l'en-tête de rapport et les 4 rapports.
- **Tests** : fichiers d'export Doctolib **fictifs** uniquement, dates calées sur la
  semaine de test ; aucun envoi vers Google dans les tests (faux serveur).

## Notifications et synchronisation — acquis (PR #296)

- **Centre de notifications** : onglet « 🔔 Notifications » (pastille de non-lus), historique
  dans le blob praticien `praticien.notifications` ({ liste, dernierId }), **aucune table**,
  **aucune purge automatique et aucun bouton de suppression**. Export CSV (lecture seule,
  sans nom de patient, protégé contre les formules de tableur).
- **Contenu d'une notification** : type, date, identifiants (patient, ordonnance, document),
  jamais un nom ni le contenu d'un message. Le détail (nom du patient, rendez-vous importés,
  ordonnance, devis ou facture) est **relu à l'affichage** dans les données du dossier ou
  dans `documents_facturation` (lecture seule) ; si la source a disparu, un message le dit.
- **Émetteurs** : import Doctolib (rendez-vous réellement nouveaux), coupure et retour de
  connexion (une seule ligne par coupure), devis ou facture émis, ordonnance créée. Les types
  du portail patient (message, devis signé, questionnaire, séquence d'exercices, protocole
  terminé) sont déclarés ; leurs émetteurs viendront avec le portail.
- **Écriture différée** : `notifierEvenement` inscrit en mémoire tout de suite et enregistre
  ~1,5 s plus tard (une seule écriture, immédiate si la page se masque).
- **Piège de synchronisation (22/10/2026)** : `saveToSupabase` renvoie tout le dossier. Un
  dossier de 11 Mo (photos « data: » déjà envoyées dans Storage et restées en mémoire) dépassait le délai
  de 8 s du rôle `authenticated` (erreur PostgreSQL 57014, HTTP 500) : bandeau rouge,
  modification perdue au rechargement. Règle : **l'envoi au cloud filtre lui-même les photos qui
  ont un chemin Storage jumeau**, quel que soit l'appelant (`savePatients`, `savePraticiens`),
  sans jamais retirer une photo sans chemin ; la mémoire est restaurée aussitôt.
- **Bandeau de synchronisation** : il affiche un **détail technique** (statuts et codes SQL
  seulement, jamais de donnée) pour diagnostiquer sans console.
- **Diagnostic d'un dossier lourd** : requêtes de lecture seule sur `pg_column_size` (par bloc
  de `user_data.data`, puis par patient). Ne jamais afficher d'identité dans ces requêtes.

## Portail patient, lot (b) — acquis (PR #298)

- **Architecture** : page séparée `patient/` (CSP sans script ni style en ligne, service worker de
  portée `/patient/` avec son propre préfixe de cache `verticy-patient-`, jamais `biomeca-`, que
  l'autre service worker purge). Compte patient = compte Supabase Auth marqué
  `app_metadata.role = 'patient'` (non modifiable par le client), lié à UNE fiche de `patients`.
- **Connexion** : le mot de passe Supabase initial est **aléatoire et inconnu** ; la date de
  naissance (AAAAMMJJ) est vérifiée par l'Edge Function `patient-connexion` (déployée sans
  jeton), une seule fois, puis un billet signé (HMAC, 10 min) à nonce consommé par UPDATE
  conditionnel permet de choisir le mot de passe. Jamais la date comme vrai mot de passe :
  une limite d'essais côté interface seule serait contournable en appelant Supabase directement.
- **Essais limités côté base** : `portail_reserver_tentative` compte l'essai AVANT de le
  vérifier (5 essais, blocage 15 min), réservée au `service_role` ; limite par adresse IP en
  plus (douce : peut dépasser de quelques requêtes simultanées). Supabase ignore une adresse
  IP falsifiée dans `x-forwarded-for`.
- **Politique de mot de passe du projet** : minuscule + majuscule + chiffre + symbole. Tout mot de
  passe fabriqué par le code doit la respecter ; si Supabase refuse le mot de passe choisi, le
  billet doit être **rendu** (sinon le patient est bloqué).
- **RLS** : politiques `RESTRICTIVE` `pas_patient` sur les tables praticien et sur le stockage
  `patient-media` ; les tables des lots suivants doivent s'appuyer sur `portail_patient_actuel()`
  (compte actif seulement). Le client n'écrit jamais dans `patient_comptes` (GRANT de colonnes
  limité au représentant légal) : création, réinitialisation et fermeture passent par
  `patient-compte` (clé d'administration serveur, qui ignore la RLS : contrôler explicitement que la
  fiche appartient au praticien).
- **Fonctions praticien** : `start-trial`, `help-chat` et `prepare-module-change` refusent un
  compte patient (sinon un patient obtiendrait un essai gratuit). Dette : les fonctions du
  calendrier acceptent encore tout compte connecté.
- **Aucune donnée lourde ni de santé dans le blob praticien** pour le portail : tables dédiées.
  Les futurs documents du portail seront copiés au moment où le praticien les partage.
- **Preuve** : `supabase/tests/portail-patient-base.test.sql` (banc d'attaques sur base jetable,
  finit par `TOUT_OK`) et `tests/portail-patient-base.test.mjs` (parcours complet des deux fonctions sur
  base simulée ; la base simulée doit rendre un tour de boucle d'événements par requête, sinon
  les appels simultanés ne s'entrelacent pas). Les attaques réelles se jouent avec des patients
  FICTIFS puis se nettoient (aucun compte `@patients.verticy.invalid` ne doit rester).
- **Pièges** : le motif `service_role` est interdit même en commentaire dans `js/`,
  `index.html` et `service-worker.js` (garde de la CI) ; ajouter un bouton à la carte patient déplace
  les `var()` de `palette-bilans.test.mjs` ; les fonctions appelées par `onclick` passent par
  `Object.assign(window, …)` pour ne pas ajouter d'avertissement ESLint.

## Portail patient, lot (b2) — acquis (PR #300)

- **Modèle** : table `documents_partages` (copies figées, jamais le blob) + bucket privé `patient-documents`
  (HTML seulement, 20 Mo). Chaque document partagé est UN fichier HTML autonome
  `<id de la fiche>/<uuid>.html` (même rendu que l'impression ; scripts, liens et attributs `on*`
  retirés, images réduites à 800 px). Devis, factures et ordonnances gardent en plus un `contenu`
  jsonb (devis/factures construits côté serveur depuis le document émis) pour la signature à venir.
- **Partage** : automatique à l'émission d'un devis ou d'une facture et à l'enregistrement d'une
  ordonnance (si le patient a un compte portail ; jamais un brouillon ; silencieux, ne bloque jamais).
  Les rapports de bilan passent par le bouton « Publier au patient » (générer un rapport ne sauvegarde
  jamais). Le praticien retire ou remet un document dans la fenêtre 🔑 ; rien n'est supprimé ni purgé.
  Un document retiré reste retiré si l'application le repartage.
- **Droits** : le client n'a aucun droit d'écriture sur `documents_partages` ni de modification ou
  suppression de fichier ; tout passe par des fonctions `SECURITY DEFINER` qui contrôlent la fiche du
  praticien, le chemin du fichier (dossier de CE patient, fichier déjà déposé) et le compte actif.
  Le patient lit seulement ses documents non retirés (`portail_patient_actuel()`) et le fichier
  correspondant (`portail_peut_lire_fichier`) ; sa seule écriture est `portail_document_lu`.
- **Piège du CDN** : le réseau de diffusion de Supabase garde une réponse 200 par adresse et jeton
  sans revérifier les droits. L'application patient ajoute donc un paramètre aléatoire `?v=` à chaque
  ouverture ; sans lui, un document déjà lu restait ouvrable après retrait. Tout futur fichier du
  portail suit la même règle.
- **Affichage patient** : cadre `iframe` avec `sandbox="allow-same-origin allow-modals"` (jamais
  `allow-scripts`) ; la CSP de `/patient/` admet le style en ligne (rendu des documents) mais aucun
  script en ligne ni `eval`.
- **Preuve** : `supabase/tests/portail-documents-partages.test.sql` (base jetable, finit par `TOUT_OK`,
  rejoué avec des règles volontairement cassées) et `tests/portail-documents-partages.test.mjs`. Les
  attaques réelles se jouent avec des patients FICTIFS puis se nettoient. Supabase interdit de
  supprimer des lignes de `storage.objects` en SQL : nettoyer par l'API Storage, avec une politique
  temporaire limitée au préfixe fictif, retirée aussitôt.
- **Pièges** : un nouveau bouton dans une page de bilan change le golden
  `tests/golden/structure-pedicurie-podo-268.json` (le régénérer pour les seules lignes ajoutées) ;
  une fiche toute neuve n'a pas d'identifiant cloud avant sa première synchronisation ; un hook ajouté
  dans `enregistrerOrdonnance` ou `emettreDocumentCourant` doit être protégé par `typeof` (harnais de
  tests).

## Portail patient, lot (B) aperçu praticien — acquis (PR #303)

- **Choix** : aperçu en lecture seule avec le jeton du PRATICIEN, jamais une session patient
  usurpée (aucun marquage « lu », aucune trace côté patient). Aucun SQL : les politiques
  `pd_praticien_select` (Storage) et la lecture praticien de `documents_partages` suffisent ;
  les vérifier dans les migrations avant de redemander un jeton Supabase.
- **Mécanisme** : `portailApercu(idx)` ouvre `window.open('about:blank')` DANS le geste du clic
  (sinon le bloqueur de fenêtres), puis fiche → compte (création automatique) →
  `patient/?apercu=<uuid>`. La page patient demande le jeton à `window.opener` par
  `postMessage` ; les deux côtés filtrent `e.origin === location.origin` ET `e.source`. La page
  filtre ses requêtes `retire=eq.false&patient_id=eq.<uuid>` (la RLS praticien renverrait sinon
  tous ses patients) et saute `portail_document_lu`.
- **Fiche neuve** : `_portailAssurerFiche(p)` l'enregistre avant 🔑, 👁 et « Publier ».
  `_syncPatientToNormalizedTables` avale ses erreurs et pose `_cloudId` avant l'écriture : après
  la synchro, VÉRIFIER la ligne en base et `delete p._cloudId` en cas d'échec, sinon un faux
  identifiant fait croire la fiche enregistrée. Contrôle hors connexion AVANT l'enregistrement.
- **Pièges** : un attribut `hidden` est écrasé par la classe `.bouton` (masquer par
  `style.display='none'`) ; chaînes JS à apostrophes sans `\"` (no-useless-escape = erreur CI) ;
  chaque bouton ajouté à la carte patient ajoute +1 `--mut`/`--card`/`--bord` à
  `palette-bilans.test.mjs` ; bumper `verticy-patient-vN` casse l'assertion CSP/SW de b2 (la
  mettre à jour).
- **Preuve** : `tests/portail-apercu-praticien.test.mjs` ; parcours réel rejouable avec des
  patients fictifs, puis nettoyage.

## Facturation, lot C1 — catégories d'actes et prise en charge par défaut (PR #305)

- **Catalogue** : les actes s'affichent en catégories repliables (`CATEGORIES_ACTES`, `_categorieActe` :
  préfixe du code du référentiel ; « Mes actes personnalisés » ouverte, `autre` par défaut).
- **Acte personnalisé** : deux menus (catégorie puis acte exact de référence) qui reprennent cotation,
  base remboursable et franchise ; colonnes `acte_reference`, `regime_defaut` (standard, ald, c2s) et
  `sync_doctolib` (migration `facturation-actes-categories.sql`, appliquée à la main, idempotente,
  rejouée sur base jetable). La liste des régimes de `documents_facturation` accepte aussi `c2s`
  (100 % de la base), dans `REGIMES_REMBOURSEMENT`.
- **Devis / facture** : le PREMIER acte coché dans un document vide reprend sa prise en charge par
  défaut ; s'il a une base remboursable, la case « tiers payant » se coche (net réellement payé par le
  patient). Le praticien peut tout changer ensuite ; ensuite son choix prime. Un devis émis reste figé.
- **Pas encore fait** : envoi automatique du devis 3 jours avant le RDV (case « Synchronisation
  Doctolib » sans effet pour l'instant) et exclusion permanente de « remise semelles ».
- **Pièges** : un test qui extrait une fonction de `biomeca.js` doit lister les nouvelles fonctions
  (`NOMS`) et les constantes utilisées ; `renderActesPage` délègue la ligne à `_htmlLigneActe`.

## Exercices — jours des circuits et bibliothèque (PR #307, #308)

- **Jours des circuits** : bloc de cases Lun-Dim juste au-dessus de « Tests Avant / Après » (bilans sport et
  posturo) : une ligne pour Express 1 et 2 (même jour, matin et après-midi), une pour l'Échauffement ;
  enregistré dans `ttt.jours` (sport) et `joursCircuits` (posturo), repris dans le rapport. Modifier la page
  du bilan posturo oblige à régénérer les goldens `structure-bilan-posturo-268.json` et
  `inventaire-couleurs-posturo-268.json` (lignes ajoutées seulement, à vérifier).
- **Bibliothèque** : base SCIOPRAXI (`exercices_base*`) modifiable par contact@verticy.fr seul
  (`est_admin_verticy()` : e-mail du JWT ET rôle différent de patient) ; les praticiens la lisent par
  `exercices_base_liste()` (noms, pastilles, chemin du PDF, jamais liens ni texte) ; exercices et catégories
  personnels (`exercices_perso*`) propres à chaque praticien ; bucket privé `exercices-pdf`
  (`<uid>/…` praticien, `base/<uuid>.pdf` admin). Plusieurs vidéos : `liens_youtube text[]` (20 au plus,
  `exo_liens_ok`). Un UPDATE ou DELETE refusé par la RLS ne lève pas d'erreur (0 ligne) : tester le nombre
  de lignes, jamais l'absence d'erreur.
- **Fiches PDF** : `pdf_fichier` = fichier livré (`assets/fiches/…`) ou fichier déposé (`base/<uuid>.pdf`),
  chemin contrôlé par une contrainte SQL et par `_exoPdfValide`. Le portail patient devra lire ce champ à
  l'affichage (jamais de copie) pour que remplacement et suppression s'y appliquent aussitôt.
- **Preuve** : `supabase/tests/bibliotheque-exercices.test.sql` (trois migrations rejouées deux fois, finit
  par `TOUT_OK`, vérifié avec règles cassées), `tests/bibliotheque-exercices.test.mjs`,
  `tests/jours-circuits.test.mjs`, parcours réel `documents/e2e-bibliotheque-exercices.mjs`.
- **Piège** : une nouvelle page s'ajoute à `PAGES_CLAIRES` (`palette-bilans.test.mjs`) ; la fonction SQL
  `exercices_base_liste` change de type de retour : `DROP FUNCTION` avant `CREATE`.

## Exercices de la bibliothèque dans les bilans (lot e2, sport et posturo)

- Les listes « catégorie → exercice » des circuits lisent la bibliothèque (`exoBibRafraichir`, `_exoBib*`) :
  base SCIOPRAXI filtrée par bilan + catégories et exercices perso du praticien ; liste de secours
  `FICHES_SYSTEMES` hors ligne. Valeurs enregistrées compatibles avec les anciens bilans : catégorie de la
  base = son code (ancien slug), exercice de la base = code privé de `<catégorie>|`, exercice perso =
  `perso:<id>`, catégorie perso = `pcat:<id>`. Les libellés choisis sont conservés (`sysLib`/`subLib`,
  `circ_*_sysLib/_subLib` en posturo) : un exercice perso supprimé reste lisible dans un bilan enregistré.
- Posturo : `circ_*_sub` est désormais aligné sur `circ_*_sys` (une case vide si pas d'exercice).
- **Plus aucune annexe PDF/QR en fin de rapport** (décision du 23/10/2026, tout sera sur le portail patient) :
  code pdf.js, collecteurs et bannière « Annexes incomplètes » supprimés, `assets/vendor/pdfjs` retiré.
  Le rapport garde le texte « Catégorie → Exercice » dans « Plan de Traitement ».
- Les listes des bilans se remettent à jour à l'ouverture d'un bilan (`nav`) ET aussitôt après toute création,
  modification ou suppression dans la page Exercices (`renderExercicesPage`).
- Bouton « Modifier » d'un exercice perso : nom, catégorie (base ou perso, l'autre colonne remise à NULL), liens,
  texte, remplacement ou retrait du PDF ; PATCH en `return=representation`, 0 ligne = erreur ; nouveau PDF retiré
  si le PATCH échoue, ancien PDF supprimé seulement après succès.
- Petit dessin devant chaque titre de catégorie (listes des 3 bilans et page Bibliothèque) : `_EXO_PICTOS` par code
  de catégorie, `_exoAvecPicto(code, libelle)` ; ⭐ pour une catégorie personnelle, 🏋️ pour une catégorie de la base
  inconnue de la liste. Ajouté à l'affichage seulement : le libellé en base ne change pas. Un nouveau code de
  catégorie de la base = ajouter son dessin dans `_EXO_PICTOS`.
- Preuve : `tests/exercices-bilans-e2.test.mjs`, parcours réel `documents/e2e-exercices-bilans.mjs`.

## Programme du patient dans les bilans (lot e3a : sport `sp`, posturo `po`, podopédiatrie `pd`)

- Bloc « 🏋️ Programme du patient » (`_progHTML`, `_progMonter`, `_progLire/_progEcrire`, `_progMaj`) : case
  « Programme de renforcement des muscles profonds des pieds » et case « Circuits d'exercices » (Express 1 et 2
  ensemble, Échauffement : une période chacun). Dates par défaut : début = lendemain du bilan (date de
  consultation, sinon aujourd'hui), fin = début + 27 jours ; modifiables (fin qui suit le début tant qu'elle
  n'a pas été touchée). Programme du pied : jours 1 à 28 dans l'ordre, puis retour en sens inverse (jour 29 =
  exercices du jour 27, jour 30 = jour 26…, `_progJourPied(n)`), 55 jours au plus (le jour 55 = exercices du jour 1 ; fin plafonnée).
- Séances par jour (`_progSeances`, tronçons de dates) : ordre Échauffement, Express 1, programme du pied du
  jour, Express 2 ; Express + pied = 3, Échauffement + pied = 2, les trois = 4. Texte dans le bilan et le rapport.
- Données : `bilanData.ttt.programmes` (sport), `bilanDataPosturo.programmes`, `bilanDataPodopediatrie.programmes`
  `{ pied, circuits, express, chauffe }` (chacun `{ actif, debut, fin }`). Podopédiatrie : tableaux Express 1,
  Express 2 (4 exercices) et Échauffement (8, ratio 30/30 ou 45/15) dans `circuitsPodo = { c1, c2, ch }`,
  catégorie → exercice de la bibliothèque (même lecture que sport via `_readSportTttExo`). L'Échauffement se
  remplit tout seul = Express 1 (ex.1-4) + Express 2 (ex.5-8), verrouillé (`_podoSyncChauffe`) ; un seul choix
  30/30 ou 45/15 à côté du titre (`pd-ch-ratio`, `circuitsPodo.ratio`) s'applique à tous les exercices.
- Posturo : `po-programmes-wrap` est un simple conteneur dans le gabarit, rempli par `_progMonter('po')` après
  injection (goldens : lignes ajoutées seulement). Reste à faire (e3b) : tableau de 28 jours du programme du pied
  (EMOM 45/15) puis portail patient.
- Séances par jour : calculées jour de la semaine par jour de la semaine (`_progSeances(p, jours)`) d'après
  « Jours des circuits » (Express et Échauffement seulement les jours cochés ; aucun jour coché pour un circuit =
  tous les jours ; programme du pied tous les jours) ; un changement de case se répercute aussitôt (écouteur
  `change` global sur `*-jours-*`). Podopédiatrie a maintenant son bloc « Jours des circuits » (`pd-jours-*`,
  `joursCircuits`).
- Posturo : « Programme du patient » et « Jours des circuits » AU-DESSUS des tableaux Express ; tableau
  Échauffement (`po-circ-ch`, ajouté par `_progMonter`) visible quand la case est cochée, rempli automatiquement
  par Express 1 + 2 (`_circChauffeSync`, lecteur `_lireLigneCircuit`), rythme `circ_ch_ratio`. Rapport : section
  « Traitements » puis circuits « Express 1 (20/10) », « Express 2 (20/10) », « Échauffement EMOM (8 min) — 30/30
  ou 45/15 », puis plan de semelles.
- Sport : un seul sélecteur 30/30 ou 45/15 (`sp-ch-ratio`) à côté du titre de l'Échauffement, appliqué aux 8
  exercices (les sélecteurs par exercice sont masqués, la donnée `ttt.ch[i].ratio` est inchangée) ; le rapport
  l'affiche à côté du titre du circuit.
- Piège : le service worker sert les .js en cache d'abord ; changer le code sans changer `CACHE_VERSION` laisse
  Joël voir l'ancienne version sur son localhost (pousser un correctif = incrémenter la version).
- Preuve : `tests/programmes-bilans-e3a.test.mjs`, parcours réel `documents/e2e-programmes-bilans.mjs`.

## Fiches PDF découpées : une fiche par exercice (PR « fiches-pdf-une-par-exercice »)

- Les fiches qui contenaient plusieurs exercices (plusieurs QR codes) sont découpées en 63 fiches d'un seul exercice,
  chacune avec SON QR code : `assets/fiches/<catégorie>/<n°>.<k> <exercice>.pdf` (en-tête de la fiche d'origine +
  bloc de l'exercice). Les fiches d'origine ne sont ni modifiées ni supprimées. Générées hors dépôt par
  `documents/extraction-qr/build_pdf.py` (pymupdf, `show_pdf_page` + QR régénéré par zxing-cpp quand le QR d'origine
  était faux), vérifiées par `verif_pdf.py` (1 page, 1 QR, lien attendu).
- Dans la base, l'exercice découpé a le code `<code de la fiche d'origine>|<clé>` et son `pdf_fichier` propre ; la fiche
  entière est désactivée (`actif=false`) mais gardée (les anciens bilans la retrouvent par le préfixe). Le SQL est
  `documents/sql-decoupage-exercices.sql` : à coller APRÈS la fusion de cette PR (sinon `pdf_fichier` pointe vers un
  fichier pas encore livré).
- Non découpées : Landau (1 exercice « superman » en 2 variantes), saccules (1 exercice rebond / corde à sauter,
  nouvelle vidéo), utricules, mâchoire, proprioception, avant / après rééducation oculaire, respiration,
  pathologies. Fiche RVO : 2 exercices (la 2e fiche n'a que le titre et le QR, la fiche d'origine n'a pas de texte).

## Exercice « Rééducation du pied » retiré de la bibliothèque

- La fiche « 1. Rééducation du pied » (28 jours) n'est plus un exercice de la catégorie « Rééducation du pied » : c'est
  le programme de renforcement des muscles profonds des pieds (case du bloc « Programme du patient »). Retirée de
  `FICHES_SYSTEMES` (liste de secours et import de la base) ; en base, `reeduc-pied|1. Rééducation du pied` est
  désactivée par SQL (jamais supprimée). La catégorie garde les 12 exercices du pied (`reeduc-pied|pied-enfant|…`,
  liste de secours = `_exoSubsSecours`). Le fichier PDF reste livré : il sert de source au tableau des 28 jours (e3b).

## Réorganisation des catégories d'exercices (PR « categories-exercices-reorganisation »)

- « Rééducation terrain moteur » est remplacée par `terrain-terrien` et `terrain-aerien` ; « Rééducation chaînes
  musculaires » par `chaine-flexion`, `chaine-extension`, `chaine-fermeture`, `chaine-ouverture`,
  `chaine-statique-expiration`, `chaine-statique-inspiration`. Les exercices changent de `categorie_id` par SQL (leur
  `code` ne change pas, donc la valeur `sub` stockée dans les bilans est le code complet). Les anciennes catégories sont
  masquées (`actif=false`), pas supprimées, seulement si elles sont vides. Dessins : `_EXO_PICTOS` ; podopédiatrie :
  `_EXO_PODO_EXCLUES` (toutes les nouvelles catégories y sont exclues).
- Réflexes archaïques : libellé « Exercice … (réflexe …) » ; « Exercice Palming oculaire » (ancienne faute
  « palping » corrigée dans la base et dans la fiche PDF). Posturale : titres « Étirement patient antériorisé /
  postériorisé / latéralisé - … ». Chaque UPDATE de libellé a la garde `libelle = ancien` : un libellé retouché à la
  main n'est jamais écrasé.
- 12 fiches PDF (titre + QR) pour les 12 exercices du pied : `assets/fiches/reeduc-pied/1.<k> <exercice>.pdf`,
  rattachées par SQL (`pdf_fichier IS NULL` seulement). La fiche 28 jours d'origine reste le programme.
- Les fiches « Stimulation réflexe » dont la 1re photo commençait au-dessus du 1er exercice (RPP, Moro, RTAC, agrippement
  palmaire, traction des mains, Babkin, RTL) ont été régénérées : une bande grise de l'en-tête était visible.
- Scripts : `documents/extraction-qr/` (`libelles.py`, `build_pdf.py`, `build_pdf2.py`, `gen_sql2.py`) ; SQL :
  `documents/sql-reorganisation-categories-exercices.sql` (à coller APRÈS la fusion de cette PR).

## Programme du pied jour par jour (lot e3b-1, PR « programme-pied-tableau-e3b »)

- Quand « programme du pied » est coché (sport `sp`, posturo `po`, podopédiatrie `pd`), le bloc affiche un tableau repliable
  « 📋 Exercices du pied jour par jour » (`_progPiedTableauHTML`, conteneur `<pref>-prog-pied-tab`, rendu par `_progMaj`).
  Source : `_PIED_JOURS` (28 jours de la fiche « Rééducation du pied », en dur dans `js/biomeca.js` ; 4 exercices par jour,
  1 seul aux jours 7, 14, 21, 28). AUCUNE dose (séries, répétitions) : elles restent sur la fiche PDF et le portail (chrono EMOM 45/15).
- Dates réelles du patient quand elles sont connues ; au-delà du jour 28, lignes en lecture seule « = exercices du jour k (retour en
  sens inverse) » jusqu'à 55 jours. Seuls les jours 1-28 sont éditables (4 menus, « — » retire un exercice).
- Modifications du praticien : `programmes.pied.modifs = { '3': ['cle', …] }` (seuls les jours différents de la fiche, nettoyés par
  `_progModifsNettoyer`) ; état en mémoire `_progModifs[pref]`, lu/écrit par `_progLire`/`_progEcrire`. Les menus sont recréés à chaque
  changement : `_progPiedRafraichir` appelle `_scheduleBilanAutosave` (l'événement `input` d'un menu détaché n'est plus capté).
- Exercices d'un jour du programme (pour le portail, e3b-2) : `_progExosProgramme(programmes, n)` (n = 1-55, gère le sens inverse et les modifs).
- Rapport (choix de Joël : bilan allégé) : une seule ligne « Programme de renforcement … : du JJ/MM/AAAA au JJ/MM/AAAA [— programme
  personnalisé] — exercices détaillés sur le portail patient » ; pas de tableau, pas de QR, pas de PDF.
- Tests : `tests/programme-pied-e3b.test.mjs` ; e2e `documents/e2e-programme-pied-e3b.mjs` (vider `_progEcrire(pref, null)` au début : le compte test garde les dates d'un run précédent).

## Largeur commune des 4 bilans (PR « largeur-bilans-1100 »)

- Sport, posturo, pédicurie et podopédiatrie avaient 980 / 860 / 900 / 900 px. Décision de Joël (24/10/2026) : 1100 px au plus, centrés,
  pleine largeur en dessous (tablette). Une seule règle CSS dans `css/biomeca.css` (juste après `.page.active`) sur le premier `div`
  de `#pg-bilan`, `#pg-bilan-posturo`, `#pg-pedicurie`, `#pg-podopediatrie` (`!important` : les largeurs sont en style en ligne ; le
  gabarit posturo, construit par script, reçoit 20 px de marge latérale). Aucun HTML modifié (tests de structure intacts). Les rapports
  (860 px) ne sont pas concernés : ils sont faits pour l'impression. Nouvelle page de bilan = ajouter son id à cette règle.
- Contrôle : mêmes largeurs à 1440 / 1280 / 1024 / 768 px, pas de défilement horizontal (script ad hoc Playwright).

## Programme d'exercices sur le portail patient (lot e3b-2a, PR « portail-programme-e3b2a »)

- **Copie figée par patient** : table `programmes_patient` (une ligne par patient, le nouveau programme remplace l'ancien), écrite
  uniquement par la fonction `programme_patient_deposer` (SECURITY DEFINER : praticien propriétaire de la fiche, patient avec compte
  portail, sinon rien n'est copié). L'application envoie des CODES d'exercices ; le serveur ajoute noms, liens vidéo, fiche PDF et
  texte d'après la bibliothèque. Le praticien ne lit jamais les liens (RLS inchangée) et aucun lien n'est envoyé par le client.
- Le patient lit sa copie seulement (RLS `portail_patient_actuel()`) et une fiche PDF du bucket privé `exercices-pdf` seulement si elle
  figure dans SA copie (`portail_peut_lire_pdf_programme`). Aucun accès à `exercices_base`. Le praticien lit les copies de ses patients
  (aperçu 🔑, vidéos comprises, pour les montrer en consultation).
- Construction pure côté application : `_progPortailConstruire(flavor, bilanData)` (`flavor` = sport / posturo / podopediatrie ; 3 formats
  de circuits ramenés à une forme unique par `_progCircuitsDe`). Séance = `{id, titre, chrono, exos:[[code,…]]}` (1 à 3 sous-exercices
  simultanés, exercice libre = `libre:<hachage>` sans vidéo) ; ordre Échauffement, Express 1, pied du jour, Express 2 ; jours cochés pris en
  compte. Une séance sans exercice choisi n'est PAS publiée : `_progPortailManques` alimente l'avertissement de la fenêtre 🔑.
- Publication : à chaque sauvegarde de bilan (`_lancerSauvegardeAutomatique` → `_portailProgrammeAuto`, différée 2,5 s, jamais bloquante,
  sans nouveau dépôt si le contenu est identique). La fenêtre 🔑 ne publie QUE s'il n'y a aucun programme (jamais d'écrasement) ; le
  bouton « Republier » force la publication du bilan qui a le plus de séances. Un vieux bilan sport avec le seul programme du pied ne doit
  jamais masquer un bilan podopédiatrie complet.
- Page patient `/patient/` : écran « Mes exercices » (jour d'aujourd'hui, flèches, choix de la séance de départ, vidéos par le lecteur
  `youtube-nocookie` seulement, fiche PDF sur la même page, séances absentes du jour expliquées avec leur prochaine date). CSP : ajout
  de `frame-src 'self' blob: https://www.youtube-nocookie.com` seulement. Tout lien ou chemin est validé dans `patient-logique.mjs`
  (`urlLecteurVideo`, `pdfPublic`, `pdfPrive`) ; un lien non reconnu est ignoré. Service worker du portail : `verticy-patient-v6`.
- Pièges : « je ne vois que le pied » = Express/Échauffement non cochés ce jour de la semaine (jours des circuits) ; tester aussi les
  autres jours avec les flèches. Le service worker garde l'ancienne version tant qu'un autre onglet Verticy est ouvert.
- Preuve : `supabase/tests/portail-programme-patient.test.sql` (banc jetable, prélude `prelude-programme-patient.sql`, finit `TOUT_OK`),
  `tests/programme-portail-e3b2a.test.mjs`. (Chrono, validation, « Bravo », notification : lot e3b-2b ci-dessous.)

## Chrono, séances validées et notification de fin (lot e3b-2b, PR « portail-chrono-validation-e3b2b »)

- **Chrono (page patient)** : logique pure dans `patient/patient-logique.mjs` (`planChrono`, `etatChrono`, `exerciceSuivantMs`,
  `debutExerciceMs`) ; le temps écoulé est la seule donnée d'état (`base` + `Date.now() - depart`), la PAUSE gèle `base`. Plan = « Prêt ? »
  5 s puis, par exercice, effort + repos (Express 20/10, échauffement 30/30 ou 45/15, pied EMOM 45/15) ; « Passer » = effort de l'exercice
  suivant, « Recommencer l'exercice », « Arrêter ». Bips générés par Web Audio (aucun fichier), triple bip à la fin, case « Son » mémorisée
  (`verticy-patient-son`), écran gardé allumé (Wake Lock) quand le navigateur le permet. Le bloc chrono est DÉPLACÉ dans la carte de l'exercice en cours (compact, `position: sticky; top: 0`, `rangerChrono()` le remet en haut à l'arrêt/fin/changement de séance) : on garde chrono et boutons sous les yeux pendant la vidéo. **Validation par exercice (décidée 24/10 soir, remplace « validation par séance au clic »)** : un exercice est validé tout seul quand son temps d'effort va jusqu'au bout (`exosTermines`) — table `programme_exos_valides` + fonction `programme_exo_valider`, badge « ✓ Validé » + carte verte, conservés après rafraîchissement (relus à l'ouverture) ; « Passer » pendant l'effort ne valide pas l'exercice sauté ; envois ratés (réseau) refaits au prochain exercice. À la fin du chrono la SÉANCE se valide seule (`validerSeanceAuto`, commentaire facultatif de la zone du bas envoyé avec) ; le bouton manuel ne sert plus que sans chrono ou si l'envoi automatique a échoué. Aperçu praticien : rien n'est écrit. **Règles ajoutées (24/10 soir)** : (1) chaque carte a un bouton « ✋ J'ai fait cet exercice sans chrono » (`validerExoSansChrono`) ; (2) la séance ne se valide QUE si tous ses exercices sont validés (`seanceComplete`) — un exercice passé bloque la validation, le message nomme l'exercice manquant, et le bouton « sans chrono » sur le dernier manquant valide la séance tout seul ; le bouton « Valider la séance » du bas n'apparaît que si tout est validé mais que l'envoi a échoué ; (3) **jour d'essai** : un jour qui n'est pas aujourd'hui (programme qui commence lundi, testé samedi) laisse tourner le chrono mais n'enregistre RIEN : badge orange « ✓ Fait (essai) », message « Essai… », perdu au rafraîchissement. **Notification du ressenti (24/10 soir)** : quand le patient écrit, corrige ou ajoute son mot, le praticien reçoit `patient_ressenti` (💬, « Ressenti d'un patient après une séance »). Côté serveur (`portail-programme-mots.sql`) : un déclencheur sur `programme_validations` renseigne `mot_at` à chaque mot nouveau ou modifié (un mot identique ou effacé ne notifie pas) et remet `mot_notifie_at` à zéro ; `programme_mot_notifie(patient, jour, séance)` renvoie `true` UNE seule fois ; les anciens mots sont marqués « déjà notifiés » à la pose. Côté application (`_portailVerifierMots`, au plus 1/min, via `nav()` et toutes les 5 min) : liste des mots non notifiés, marque puis crée la notification avec identifiants seuls (`cible.patientId` + `seance {jour, id}`), le mot n'est JAMAIS copié. Détail de la notification : le mot est relu en base (`_notifChargerMot`, texte seulement, réponse tardive ignorée) + rappel « pour adapter le programme : bilan → traitement, puis 🔑 Republier ». Service worker praticien `biomeca-v242`.
  **Blocage des notifications d'un patient + rythme (24/10 soir)** : colonne `patient_comptes.notifications_bloquees_at` (droit UPDATE du praticien propriétaire sur CETTE colonne seulement ; le patient ne la lit ni ne l'écrit) ; interrupteur « Notifications de ce patient » dans la fenêtre 🔑 (`_portailHtmlBlocage`, `portailBasculerNotifications`, confirmation avant blocage). Le SERVEUR décide : les triggers `programme_validations_mot` et `programme_fins_bloquees` inscrivent mots et fins « déjà notifiés » tant que le patient est bloqué (enregistrés, lisibles dans « Suivi des séances », aucune notification) ; au blocage, ce qui attendait est aussi réduit au silence (`portail_blocage_purge`) ; au déblocage rien de rétroactif. Même colonne pour la future messagerie. Si le SQL n'est pas posé, `_portailLireCompte` retombe sur la lecture sans la colonne (la fenêtre reste utilisable, section masquée). Rythme : `_portailVerifierNotifications` toutes les 30 s onglet visible (jamais masqué) + au retour sur l'onglet ; sur Clever Cloud ce polling pourra être remplacé par du temps réel. Messagerie (carte « Bientôt disponible » dans l'accueil patient en attendant) : le praticien verra « Lu » sous son message quand le patient l'a lu ; le patient n'aura JAMAIS cette information sur ses propres messages. Preuve : `portail-notifications-blocage.test.sql` (19 contrôles, 7 mutations), `tests/portail-blocage-notifications.test.mjs`, E2E `e2e-portail-blocage-praticien-e3b2b.mjs`, `e2e-portail-delai-notifications-e3b2b.mjs`, `e2e-portail-accueil-messagerie-e3b2b.mjs`. Service workers `biomeca-v243`, `verticy-patient-v17`.
  **Messagerie patient ↔ praticien (24/10 nuit, branche feat/portail-messagerie)** : fil unique par patient, texte seul, 1000 car. ; patient limité à 5 messages/10 min et 30/24 h (serveur, verrou par patient) ; modification par l'auteur dans les 5 min (anciennes versions conservées dans `messages_portail_versions`), jamais de suppression ; « Lu » (`lu_at`) visible du praticien seulement (le patient lit via `messagerie_lire_patient`, qui ne renvoie pas `lu_at`). Aucun droit direct sur les tables : fonctions SECURITY DEFINER `messagerie_*` (SQL en 5 blocs < 4000 car. : a-tables, b1, b2, c, d). Patient bloqué : écrit, message inscrit « déjà notifié » (triggers + purge au blocage), le praticien lui répond quand même. Messagerie désactivable par patient (`patient_comptes.messagerie_desactivee_at`, fenêtre 🔑) : historique relisible, plus d'écriture. Praticien : notification `patient_message` (identifiants seuls) par polling 30 s (`_portailVerifierMessages`), pastille 💬 sur la fiche, détail → « Ouvrir la conversation » = aperçu `?apercu=<fiche>&ecran=messagerie` où il écrit au nom du cabinet ; chaque message du praticien consigne une notification `email_essai` (e-mail sans contenu, boîte d'essai, non envoyé). Preuves : `supabase/tests/portail-messagerie.test.sql` (100 contrôles, 28 mutations dont 1 équivalente), `tests/portail-messagerie.test.mjs`, E2E `e2e-portail-messagerie.mjs` (39) et `e2e-portail-messagerie-praticien.mjs` (21). Service workers `biomeca-v255`, `verticy-patient-v19`.
  **Mot du patient (24/10 soir)** : la zone « Un mot pour votre praticien » est visible dès le départ le jour même ; le mot part avec la validation, et APRÈS la validation le patient peut l'écrire ou le corriger jusqu'à minuit (fonction `programme_seance_commenter` : patient seulement, jour même, séance déjà validée, 500 car., mot vide = effacé ; migration `portail-programme-commenter.sql`, test `portail-programme-commenter.test.sql`). Piège CSS : `.bouton { display: block }` écrasait l'attribut `hidden` → règle `.bouton[hidden]`. Le praticien lit le mot dans « Suivi des séances ». PIÈGES : « je ne vois pas Validé » = jour affiché ≠ aujourd'hui OU page ouverte dans l'APERÇU PRATICIEN (bandeau jaune) : dans l'aperçu, rien n'est jamais enregistré ; le chrono montre seulement « ✓ Fait (aperçu) » à l'écran (orange), sans envoi (test `e2e-portail-chrono-apercu-e3b2b.mjs`). Case « Son » : la règle générale `input` du portail (largeur 100 %) doit être neutralisée (`.case-son input`). **Écran d'ordinateur (≥ 700 px)** : la carte de l'exercice en cours tient dans la hauteur de l'écran (vidéo réduite : largeur = `(100vh − 340px) × 16/9`, texte limité à 4,6 em avec défilement, chrono en deux lignes compact) ; à la fin du chrono il RESTE dans la dernière carte pour que « Validé » et le message restent visibles. Mesure rejouable : `documents/e2e-portail-chrono-ecran-e3b2b.mjs` (1280×720, 1366×768, 1920×1080, 1/2/3 vidéos).
  **Sous-exercices simultanés (2 ou 3)** : côte à côte dans la carte (`.sous-exercices[data-nb]`), UN seul chrono ; la fiche PDF s'ouvre en pleine largeur sous la grille (`.fiches-carte`).
  Quitter l'écran arrête tout (`montrer`).
- **Validation** : table `programme_validations` (patient, jour, séance, commentaire ≤ 500, une ligne par jour et séance, jamais modifiée) et
  fonction `programme_seance_valider(p_jour, p_seance, p_commentaire)` (patient seulement, jour d'aujourd'hui à l'heure de Paris
  — `portail_aujourdhui()` —, séance présente dans SA copie). Aucun droit d'écriture direct. « Bravo, vous êtes à jour » = toutes les
  séances du jour validées ; jours passés non validés : « non faite » sans bouton ni reproche ; aperçu praticien en lecture seule.
- **Fin de programme** : quand toutes les séances du DERNIER jour du programme publié sont validées, le serveur crée une ligne
  `programme_fins` (une par programme publié ; un nouveau programme donne une nouvelle fin). L'application praticien la lit
  (`_portailVerifierFins`, au plus 1/min, via `nav()` et toutes les 5 min), appelle `programme_fin_notifiee` (renvoie `true` UNE seule
  fois) puis crée `patient_protocole_termine` (identifiant de fiche seulement). Une fiche inconnue sur l'appareil n'est ni marquée ni notifiée.
  Un jour du programme manqué n'empêche pas la fin : c'est la validation du dernier jour qui la déclenche.
- **Suivi côté praticien** : fenêtre 🔑 → « Suivi des séances » (`_portailChargerSuivi`, `_suiviSeances`) : validées/prévues sur 7 jours
  glissants + liste datée avec commentaires (texte seulement, jamais en HTML).
- Preuve : `supabase/tests/portail-programme-validations.test.sql` (banc jetable : prélude, `portail-programme-patient.sql`,
  `portail-programme-validations.sql`, `portail-programme-exos-valides.sql`, puis les deux tests ; finissent `TOUT_OK` ; mutations toutes détectées),
  `tests/portail-chrono-e3b2b.test.mjs`, `tests/portail-suivi-praticien-e3b2b.test.mjs`, E2E `documents/e2e-portail-chrono-e3b2b.mjs`
  (horloge simulée) et `e2e-portail-suivi-praticien-e3b2b.mjs`. Service workers : `biomeca-v241`, `verticy-patient-v17`.

## Devis automatique, catalogue par praticien, carte Ostéopathie, état de publication — acquis (PR #326 à #329)

> **OBSOLÈTE (PR #374, v360)** : le devis automatique à l'import Doctolib décrit ci-dessous a été supprimé (voir la section « Devis manuel des semelles »). Seuls restent valables le catalogue par praticien, le bouton « Supprimer » des actes personnalisés et le piège du trigger.

- **Devis automatique à l'import Doctolib (PR #329)** : `_devisAutoApresImport`, appelé par `_lancerImportDoctolib`. Tout RDV À VENIR dont
  le motif est égal (accents et casse ignorés) au titre d'un acte du catalogue coché « Devis automatique à l'import Doctolib »
  (`sync_doctolib`, actif) crée ET émet un devis, après un récapitulatif avec confirmation. Le devis reprend l'acte TEL QUEL (prix,
  cotation, base remboursable, prise en charge par défaut) : il n'y a ni mode « semelles » ni paramètres de calcul (retirés, l'acte
  personnalisé contient déjà bilan + part Sécurité sociale déduite + complément). Anti-doublon : `documents_facturation.source_rdv`
  (index unique par praticien, le 409 est absorbé). Intitulé ou patient inconnu, ou échec : notification `devis_auto_ignores`
  (RDV nouveaux seulement). Le devis émis est partagé tout seul au portail (`documents_partages`) ; le filet en cas d'erreur est
  le retrait via 🔑, puis un devis manuel. La table `devis_auto_parametres` et la colonne `actes_catalogue.devis_mode` existent en base
  mais sont vides et inutilisées.
- **Piège trigger** : toute migration qui redéfinit `documents_facturation_garde` doit partir de sa DERNIÈRE version (tiers payant,
  `part_secu_cents`, `source_rdv`), sinon les gardes précédentes sautent. Banc de test = faux serveur en mémoire (409 sur doublon) +
  sabotages (`tests/devis-automatique.test.mjs`, `supabase/tests/devis-automatique.test.sql`).
- **Bouton « Supprimer » des actes personnalisés** : policy DELETE `delete_own_perso` limitée à `perso = true` ; les actes du
  référentiel ne se suppriment pas ; les devis et factures gardent une copie de leurs lignes.
- **Catalogue PAR PRATICIEN** (décision) : actes et tarifs rangés par compte (RLS `user_id`), chacun les siens. Les sous-comptes
  titulaire / assistant / remplaçant ne sont PAS construits. L'import range aujourd'hui tout sous `praticiens[0]` : il faudra
  rapprocher chaque agenda Doctolib (colonne « agenda » du CSV) du bon praticien.
- **Carte Ostéopathie (PR #327)** : OBSOLÈTE pour le bouton (désormais actif, voir « Bilan ostéopathie — lot O1 » plus bas) ; cinquième carte de l'écran des bilans (au départ « Bientôt disponible »). Grille de 5 colonnes (2 sous 900 px). Variables `--osteo-vif` / `--osteo-encre` réservées à ce thème turquoise ; le
  posturo passe en vert foncé (`--posturo-encre`), rapport posturo compris. Tests figés à connaître : `fenetres-claires-268` (structure
  des fenêtres), `palette-bilans` (comptes de `var()` par famille, aucune couleur hexadécimale dans la zone des bilans),
  `bilan-posturo-clair-268` (inventaire des couleurs en dur).
- **État de publication des rapports (PR #328)** : à côté de « Publier au patient », `_portailMajEtatRapports` affiche « Publié le … ✓ à
  jour » ou « Publié le … · mis à jour depuis ». La fiche garde seulement date + empreinte (`rapportsPublies[module] = { date, emp }`),
  jamais le contenu ; `_portailEmpreinteRapport` ignore la ligne « Généré le … » qui change chaque jour. Rafraîchi toutes les 3 s sur
  la page active seulement.
- **Fenêtres larges (PR #326)** : la fenêtre 🔑 « Accès au portail » (`#portail-patient-modal`) est élargie (`max-width: min(960px, 96vw)`).
- **Service workers** : praticien `biomeca-v255`, patient `verticy-patient-v19`.
- **Prochain lot** : signature du devis par le patient dans `/patient/` (tracé, IP serveur, horodatage, empreinte SHA-256 de la copie
  figée, code e-mail pour les mineurs) ; la notification `patient_devis_signe` est déjà déclarée.

## Signature du devis par le patient — acquis (PR #331)

- **Parcours patient** : dans « Mes documents », un devis valide porte « ✍️ À signer » (puis « ✓ Signé », ou « Expiré »). Le patient lit le
  devis, coche « J'ai lu ce devis et je l'accepte », trace sa signature au doigt (canvas, PNG) et signe. Jamais d'e-mail du devis ; aucune
  signature dans l'aperçu praticien (lecture seule).
- **Mineur** (moins de 18 ans d'après la date de naissance de la fiche, ou date inconnue) : code à 6 chiffres, valable 10 minutes, 3 codes
  par 15 minutes, 5 essais puis code invalidé ; un nouveau code invalide le précédent. Le code part à l'adresse du COMPTE patient (le parent
  qui prend le rendez-vous). Mode essai (aucun e-mail réel avant l'hébergement HDS) : le serveur rend le code et l'écran l'affiche dans un
  bandeau « Mode essai » ; réglage `portail_reglages.signature_code_essai` à '0' quand l'envoi réel existera.
- **Serveur** (6 blocs SQL `portail-devis-signature-*.sql`, chacun < 4000 caractères) : fonctions `devis_etats_patient`,
  `devis_signature_code_demander`, `devis_signer` (SECURITY DEFINER, aucun droit direct sur les tables). IP et date sont lues côté serveur
  (`request.headers`), jamais envoyées par le client. L'empreinte SHA-256 porte sur `documents_partages.contenu` (copie figée) ; elle est
  recalculée à la signature et comparée à celle que le patient a vue (`devis_modifie` sinon). Signature unique et non modifiable ;
  un devis signé est figé (contenu, fichier, titre) et `documents_partager_facturation` ne l'écrase plus. Devis expiré
  (`valide_jusqu_au`) ou retiré via 🔑 : non signable (la preuve d'un devis signé reste lisible du praticien).
- **Piège** : un RAISE annulerait le décompte des essais d'un mauvais code ; `devis_signer` RENVOIE `{ok:false, restants}` pour ce cas
  seulement. Le patient et le praticien partagent le rôle `authenticated` : la table des signatures est lisible par sa politique
  `praticien_id = auth.uid()` (le patient voit 0 ligne). Toute migration qui redéfinit `documents_partager_facturation` doit partir de la
  version du bloc D.
- **Praticien** : « ✍️ signé le … » dans la liste 🧾, la fenêtre du devis et la fenêtre 🔑 ; bloc de preuve (date, IP, empreinte, tracé) dans
  la fenêtre et sur l'impression ; notification `patient_devis_signe` (identifiants seuls, polling 30 s via `_portailVerifierSignatures`,
  jamais pour un patient bloqué). Les harnais qui extraient `chargerDocuments` / `_htmlDocumentEmis` doivent lister
  `_chargerSignaturesDevis`, `_notifDateHeure`, `_htmlBlocSignature` et la variable `_docSignatures`.
- **Preuve** : `supabase/tests/portail-devis-signature.test.sql` (83 contrôles, 31 sabotages), `tests/portail-devis-signature.test.mjs`,
  E2E navigateur `e2e-portail-devis-signature.mjs` (39 contrôles). Service workers `biomeca-v255`, `verticy-patient-v19`.
- **À faire avant le réel** : faire valider la valeur légale de la signature ; décider de la conservation légale (la suppression d'une
  fiche patient supprime en cascade ses signatures) ; envoi réel du code par e-mail après HDS.

## Questionnaire patient et arrivée d'un RDV — acquis (PR #333, #334)

- **Questionnaire** (PR #333) : table `questionnaires_patient` (un seul questionnaire ouvert par patient, RLS), adulte (20 questions, 5 blocs)
  ou enfant (11) d'après l'âge ; le parent remplit avec son compte (pas de code). Le patient modifie jusqu'au RDV, la fiche reste en lecture
  seule pour lui. Fonctions SECURITY DEFINER `questionnaire_demander / _lire_praticien / _retirer / _integrer / _a_notifier / _notifie` ;
  validation par liste blanche de clés et bornes (`questionnaire_valider`). Jamais de contenu médical dans une notification ou un e-mail.
- **Intégration au bilan** (`_qstFaits`, `_qstPlan`, `_qstEcrireBilan`, `_qstInjecterBouton`, bouton dans la 1re section du bilan) avec aperçu
  puis validation du praticien : antécédents, examens, traitements, appareillage = ajout daté « (déclaré le …) » sans doublon ; poids,
  taille, sport, métier = remplacement dans la fiche ; motif, douleur, EVA = bilan seulement ; jamais d'écrasement d'une saisie du
  praticien. Intégré une seule fois ; relecture des réponses pendant 30 jours (`_qstListe`). Tout ce qui n'a pas de case va dans
  « Notes complémentaires » (`po-notes`, `ped_notes_generales`, `podo_notes_generales`, `notes_generales` en sport).
- **Arrivée d'un RDV** (PR #334, saisie manuelle de l'agenda ; l'import CSV Doctolib reste à faire) : moteur unique `_rdvOrganiser`
  (fiche sans doublon nom+prénom+naissance, accès portail idempotent, devis immédiat si le motif est un acte, e-mail d'essai, questionnaire
  programmé). Obligatoires : nom, prénom, e-mail ; la date de naissance est facultative (valide si saisie). Il manque quelque chose, ou
  l'accès est impossible : RIEN n'est envoyé et la notification `rdv_sans_envoi` le dit. RDV passé : dispositif non lancé. Déplacé :
  `questionnaire_replanifier` ; supprimé : `questionnaire_retirer_source`. Source du RDV = `ag:<id de l'événement>`.
- **Programmation** (SQL `portail-questionnaire-e1..e4`) : `visible_des` = RDV − 3 jours (vide = visible tout de suite), `source_rdv`
  (index unique praticien+source), `envoi_signale_at`. Le patient ne voit ni n'écrit avant `visible_des` (règle côté serveur, indépendante
  de l'ouverture de Verticy). E-mails d'essai « questionnaire disponible » (J-3) et « rappel » (J-1, non rempli, au moins 12 h après l'envoi)
  signalés par `_portailVerifierQuestionnairesProgrammes` (30 s, Verticy ouvert) ; le serveur marque chaque envoi une seule fois.
  **Limite** : sans planificateur serveur, ces deux e-mails n'apparaissent que Verticy ouvert (à lever après l'hébergeur HDS).
- **E-mails d'essai** : notification `email_essai` avec champ `mail` (`acces`, `acces_devis`, `devis`, `questionnaire`, `rappel`) ; le texte est
  reconstitué à l'affichage (`_rdvTexteMail`, `_notifChargerMail`), jamais stocké. Identifiants une seule fois par compte
  (`patient.accesEnvoyeLe`, compte jamais connecté).
- **Code provisoire** (fiche sans date de naissance) : `patient_comptes.code_provisoire` (XXXX-XXXX, aucun droit de colonne, effacé par un
  trigger dès que le statut n'est plus « initial »), généré par `patient-compte` (creer, reinitialiser), accepté par `patient-connexion` à la
  place de la date tant que le compte est « initial », effacé au choix du mot de passe. Le praticien le lit par `portail_code_provisoire`
  (clé 🔑 de la fiche et texte de l'e-mail d'essai) ; jamais renvoyé dans une réponse de fonction. Déployer `patient-connexion` AVANT
  `patient-compte` (verify_jwt : connexion false, compte true).
- **Fenêtre « Nouvel événement »** : 3 choix (RDV patient existant / nouveau patient / texte libre), 2 colonnes (980 px), motifs = usuels +
  actes personnalisés + actes « Synchronisation Doctolib » (`_rdvMotifsPropose`). **Vues de l'agenda** : Jour / Semaine / Mois partagent
  `_agRenderTimeGrid` ; les événements de journée entière ou de 20 h et plus (« bandeaux ») vont dans une rangée du haut (`_agEstBandeau`) ;
  au-delà de 2 RDV simultanés (4 en vue Jour) ils se mettent en cascade (`_agGeomEvenement`) ; l'en-tête compense la barre de défilement du corps.
- **Pièges** : le golden `tests/golden/structure-fenetres-268.json` se régénère SEULEMENT pour les clés touchées (`JSON.stringify(…, null, 1)`),
  sinon diff de milliers de lignes ; un nouveau libellé « _ » dans « Nouveau patient » le modifie aussi. Les harnais qui extraient les
  fonctions `\_rdv_`doivent lister les dépendances (voir`tests/rdv-organiser.test.mjs`). La suite vitest complète dure ~5 min : ne rien lancer
  en parallèle (délais de 5 s dépassés sinon).
- **Preuve** : `supabase/tests/portail-questionnaire*.test.sql` (79 + 57 contrôles) et `portail-code-provisoire.test.sql` (14), mutations SQL et
  JS (aucun survivant utile), `tests/rdv-organiser.test.mjs`, `tests/agenda-vues.test.mjs`, E2E navigateur (`e2e-portail-questionnaire*.mjs`,
  `e2e-agenda-rdv-organiser.mjs` 43, `e2e-agenda-vues.mjs` 19), banc réel `attaques-code-provisoire.py` (21 contrôles, patients fictifs).
  Service workers `biomeca-v261`, `verticy-patient-v20`.
- **À faire** : import CSV Doctolib qui crée les fiches inconnues (format de l'export à confirmer), e-mail d'accès réel et envoi planifié
  après l'hébergeur HDS, landing.

## Landing page — acquis (PR #336)

- **Structure** : `js/landing-fonctions.js` (données RUBRIQUES + icônes SVG + menu + pages), vue `lpVue('accueil'|'praticien'|'fonction')` dans `js/landing.js`.
- **Vue praticien** (connecté) : titre en tête, formulaires de connexion/inscription/réinitialisation à portée, 5 prix (liens Stripe intacts, 10 au total).
- **Vue patient** (avant connexion) : pas de tarif, pas de sujet praticien.
- **Pages de fonctionnalités** : 5 rubriques validées, photos des bilans `assets/bilans/illus-*.jpg` (ratio 0,834, jamais recadrées), fonctions futures marquées `avenir:true`.
- **Confort** : case « Se souvenir de moi » (e-mail seul en localStorage, jamais le mot de passe), œil du mot de passe sur les 3 formulaires.
- **Logo** : version transparente `verticy-logo-simple-transparent.png` sur les 3 cartes de la landing, préchargée par le service worker. Pictogramme (50 px) plus grand que le wordmark (15 px).
- **Service workers** : `biomeca-v262`. Pages « Mannequin 3D du patient » et « Mécanismes lésionnels » livrées (captures `assets/landing/visualisation-3d.png`, `mecanismes-lesionnels.png`, 1280×800, patiente fictive, précachées).

## Refonte du design intérieur (logiciel praticien) — acquis (PR #342 à #347)

Refonte CSS seulement, par lots, chaque bloc ajouté en fin de `css/biomeca.css` sous `/* Refonte « premium » — lot N */`, tout borné à `body.theme-clair`. Aucun HTML ni JS modifié, aucune couleur d'identité des bilans (`--posturo-*`, `--sport-*`, etc.) redéfinie.

- **Lot 1 — socle** (#342) : barre du haut (onglets flexibles, boutons de droite fixes), fond de page, cartes, boutons, champs, titres.
- **Lot 2 — liste et fiche patient** (#342) : cartes patients, fiche détaillée, photos non recadrées, barre du haut (Déconnexion en bouton rouge visible).
- **Lot 3 — agenda** (#343) : calendrier en premier, 3 encadrés de connexion en colonnes, jour sélectionné lisible (blanc sur bleu), couleurs par compte (`--ev-bg`/`--ev-fg`) non redéfinies.
- **Lot 4 — pages des bilans** (#344) : titres agrandis (y compris bilan postural construit par JS), onglets en pastilles, accueil sport en grille 4 colonnes (≥ 1100 px), étiquettes compactes, bandeau patient vide masqué.
- **Lot 5 — pages de gestion** (#345, #346) : devis/factures, ordonnances, stérilisation, catalogue d'actes, rapports (sport et postural). Barre de titre séparée, cartes, boutons, libellés à 11,5 px. Fenêtre « Accès au portail patient » en cartes distinctes, 2 colonnes dès 900 px, en-tête fixe.
- **Lot 6 — paramètres, notifications, praticiens, exercices, Assistant** (#347) : cartes uniformes, titres bleus distinctifs, notifications en lignes aérées avec ombre au survol, FAQ en fond clair avec recherche, Assistant (chat) stylé.

**Piège** : `/tmp` est un tmpfs de 512 Mo — le remplir (profils Chromium, captures) fait planter Chrome (« Target crashed »). `df -h /tmp` avant chaque session de captures.

**Piège** : `palette-bilans.test.mjs` analyse toutes les règles CSS contenant `border:` — utiliser `border:0; box-shadow:0 0 0 1px <couleur>` pour les contours de cartes dans un nouveau bloc. Les tests de bornage doivent ancrer sur `/* Refonte « premium » — lot N` et borner la fin du bloc au début du lot suivant.

**Piège** : ne jamais `pkill -f chrome` (exit 143). Chrome headless : `args:['--no-sandbox','--disable-gpu']`.

## Profil du patient et chaînes musculaires — acquis (PR #354, #355)

Le mannequin 3D déduit de ses valeurs un **profil du patient** et la **chaîne musculaire** correspondante : une HYPOTHÈSE à confirmer
par le praticien, jamais un diagnostic (même cadre que les mécanismes lésionnels). Le contenu des chaînes vient du cours de
l'organisme : ne rien ajouter qui n'en vienne pas, chaque rappel affiché porte son numéro de diapo.

- **Code** : `js/mannequin3d/chaines.js` (fonctions pures, testées : `tests/mannequin3d-chaines.test.mjs`). `evaluerProfil(valeurs, {yeux})`
  renvoie zones notées 0–4, score de chaque chaîne, chaînes exprimées et dominante, compensations locales, profils
  (`postural` = Mézières / Myers, `chainiste` = Busquet / GDS, `biomecanique`, ou combinaisons) et entrée haute / basse / mixte.
  HTML : `htmlProfil` (encadré sous les mécanismes) et `htmlProfilRapport` (rapport, seulement si la case « Inclure au rapport »
  est cochée ; stockée dans `mannequin3d.profilRetenu`). Profil proposé pour l'adulte, le sport et TOUTES les périodes de l'enfant.
- **Chaînes** : posturales (grande postérieure, grande antérieure, ligne latérale D/G, ligne spiralée D/G ; les deux dernières n'existent que
  chez Myers) et chaînistes (extension = PM, flexion = AM, AP, PA, fermeture = AL, ouverture = PL ; AL et PL peuvent être unilatérales).
  Les signes de chaque chaîne sont la liste validée par le praticien ; un test impose que chaque valeur d'un tableau type de chaîne soit un
  signe de sa chaîne, dans le bon sens.
- **Seuils réglables** (`definirSeuilsProfil`, pas d'écran de réglage) : chaîne exprimée dès 40 %, dominante avec 15 points d'écart,
  compensation locale = niveau ≥ 3, ou niveau ≥ 2 d'un seul côté hors signes d'une chaîne exprimée, « plusieurs » zones = 3.
  Niveaux 0–4 = amplitudes `qual` du curseur ; le seuil du niveau 1 est celui du cabinet quand il existe.
- **Curseurs ajoutés** : avancement / recul du bassin (`bassin_avance`, bassin seul : thorax et pieds fixes), mandibule (`mandi_transl`,
  `mandi_antep`, blend shapes créés au chargement par `ajouterMorphMandibule`), « Flexion / extension du coude » (−20 à 140, 0 = coude
  neutre à 20° de flexion, `COUDE_NEUTRE` mesuré par modèle). Le repère vert de la tête est au niveau des YEUX (`angles.yeux`).
- **Tableaux types** : 16 tableaux de chaînes + flessum / récurvatum D/G ; menu à 8 catégories dépliables (`CATEGORIES_TABLEAUX`,
  `TABLEAUX[k].categorie`) ; E2E : `tests/e2e/fixtures/tableau.ts` (`choisirTableau`).

**Pièges appris**

- Ne JAMAIS appeler `updateMorphTargets()` pour ajouter des blend shapes : la table des déformations du modèle (cyphose, lordose,
  genoux) est réécrite et ces curseurs cessent de fonctionner. Compléter le dictionnaire existant.
- Les os de l'avant-bras n'ont pas la même orientation d'un modèle à l'autre : toute pose « neutre » d'une articulation se mesure
  par modèle (angle réel entre os), pas à l'œil sur un seul.
- Un `<summary>` du menu des tableaux et ceux des groupes de curseurs coexistent : cibler `details.m3d-grp > summary` dans les E2E.
- **Stockage local** : la ligne `user_data` contient `data` (TOUS les patients). La copie d'abonnement du mode hors connexion
  (`bm4-acces-cache:<uid>`) ne doit garder que les colonnes d'abonnement, sinon elle double le stockage (alerte « 10 Mo ») et conserve des
  bilans supprimés jusqu'à la connexion suivante. Les copies `bm4-recuperation:<uid>:<t>` (saisie locale non appliquée après un conflit de synchronisation) sont limitées aux
  3 plus récentes (`COPIES_RECUPERATION_MAX`) : le message de reprise annonce le retrait des plus anciennes AVANT de les retirer ; les patients
  ne sont jamais touchés.

## Reprise des « captures 4 vues » sur le mannequin 3D — acquis (PR #357, #358)

Le bouton « 📸 Reporter les 4 vues » (sous le mannequin des trois bilans) PROPOSE des valeurs de curseurs d'après les angles déjà calculés
par « Analyse posturale — captures 4 vues » (`bilan._postureAnalysis[vue].angles`, vues face, dos, profilG, profilD). Rien n'est écrit sans
clic sur « Appliquer la sélection » ; un curseur déjà réglé n'est jamais coché d'office.

- **Code** : `js/mannequin3d/reprise-4vues.js` (`calculerReprise(analyse)`, fonction pure, testée : `tests/mannequin3d-reprise-4vues.test.mjs`) ;
  panneau d'aperçu dans `ui.js` (option `analyseVues` de `monter`, branchée dans `biomeca.js` pour le postural, le sport et la podopédiatrie).
- **Règles** : moyenne des vues où une mesure existe ; une mesure sous le seuil du cabinet n'est pas reportée ; valeurs bornées aux curseurs.
  Cyphose et lordose = dépassement du seuil « hyper » du cabinet. Hyperlordose cervicale = extension de la tête (dépassement du seuil) +
  antépulsion estimée d'après l'angle cranio-vertébral. Les conversions % → cm (thorax) et angle → cm (antépulsion) utilisent des hypothèses
  (`LARGEUR_APPUI_CM`, `LONGUEUR_C7_TRAGUS_CM`) et sont marquées « estimé » à l'écran.
- **Fermeture viscérale** (face) : buste dévié sur la photo → l'angle entre la ligne des épaules et la ligne du bassin va sur
  `tronc_incl`, du côté de la fermeture, sans reporter épaule ni bassin (pas de double compte) ; buste droit → épaule du côté de la
  fermeture abaissée (`ceinture_incl`) et bassin du même côté monté (`bassin_bascule`). Le curseur d'inclinaison du buste ne fait pas
  basculer le bassin du mannequin.
- **Pièges** : signes inversés entre l'analyse (+ = côté D plus HAUT) et les curseurs `ceinture_incl` / `bassin_bascule` (+ = côté D BAS) ;
  la rotation de la tête n'est reprise que de la face (signe ambigu au dos) ; mesures sans curseur équivalent (rachis de dos, scapulas,
  sillon inter-fessier, triangles de la taille, axe jambier, translation du bassin, mandibule, nombril, antériorisation globale, hanche,
  nez tordu) listées « non reportées » dans l'aperçu.
- **Ouverture sans écriture** : `etatMannequinVide(e, sexeParDefaut)` (parametres.js) ; les `onChange` du mannequin n'enregistrent pas un
  état neutre par défaut tant que `mannequin3d` n'existe pas (l'ouverture de la section déclenchait une sauvegarde, donc l'alerte de
  stockage). E2E : `tests/e2e/mannequin3d-ouverture-sans-ecriture.spec.ts` et `mannequin3d-reprise-4vues.spec.ts`.

## Exercices automatiques des circuits Express — acquis (PR #360, #361)

Le bouton « ✨ Proposer les exercices des circuits » (posturo `psec-8`, sport `ssec-9`, podopédiatrie `#pd-circuits-tables`) PROPOSE
des exercices pour les 8 lignes des circuits Express d'après le bilan. Rien n'est écrit avant « Appliquer » ; on complète sans écraser,
sans doublon, et une proposition déjà présente ne consomme pas de ligne.

- **Code** : logique pure `js/mannequin3d/exercices-auto.js` (`proposerExercices`, `resoudre`, `planifier`, `detecterPathologies`), lecture du
  bilan et aperçu dans `biomeca.js` (`_exoAutoContexte`, `_exoAutoOuvrir`). Tests : `tests/exercices-auto.test.mjs`,
  `tests/pathologies-fiches.test.mjs`, E2E `tests/e2e/exercices-auto.spec.ts`.
- **Emplacements** : 1 = exercices principaux (priorité d'affichage : chaîne, terrain aérien/terrien, réflexes, vestibule, tronc cérébral ;
  priorité de SÉLECTION s'il y a plus de propositions que de lignes : chaîne, terrain, vestibule, tronc cérébral, nerfs, puis réflexes,
  proprioception, pied ; le surplus passe en emplacement 3) ; 2 = respiration, en alternant « Faim d'air » et « Respiration pour le stress »
  (jamais deux respirations dans une ligne) ; 3 = visuel, mandibule (ATM) et nerfs crâniens qui ne tiennent pas en 1. Les 8 premiers
  emplacements sont toujours remplis : les nerfs crâniens débordent en 1 tant qu'il reste des lignes libres (visuel et mandibule jamais).
- **Chaînes** : Myers (profil du mannequin) — antériorisé = ligne postérieure = étirement postérieur ; postériorisé = antérieure = étirement
  antérieur ; latéralisé = ligne latérale = étirement latéral ; chaînistes (flexion, extension, fermeture, ouverture, statiques) ; le profil
  biomécanique/organique/articulaire donne « Rééducation articulaire ». Les mécanismes lésionnels ne servent pas ici : anamnèse et tout ce qui
  est coché ou écrit dans les sections du bilan.
- **Nerfs crâniens** : 13 catégories (NC1 à NC12 + tronc cérébral), créées par migration SQL et liste de secours `FICHES_SYSTEMES`
  (`nouveau: true`, exclues de l'import initial), réservées au sport et au posturo. NC8 porte tout le vestibulaire (les exercices
  vestibulaires y ont été déplacés, mêmes codes). Tronc cérébral : côté = total de la colonne nerfs crâniens (recapillarisation incluse), à
  égalité le praticien choisit ; seuls les nerfs cochés du côté retenu sont proposés. « Utricules » seulement si le bilan contient une donnée
  vestibulaire.
- **Podopédiatrie** : réflexes `podo_reflexe_*`, valgus/varus, chaînes posturale et chaîniste ; ni vestibulaire, ni proprioception, ni terrain.
  Réflexe sans fiche = listé « aucune fiche », jamais inventé.
- **Pathologies (lot 4)** : les catégories `pathologies-*` ne sont plus dans les listes Express ; 7 cases « Programmes de réathlétisation »
  (`{pref}-prog-pat-{cle}`, `programmes.patho`) dans « Programme du patient » des 3 bilans, cochées par détection de termes dans l'anamnèse
  et les textes (variantes, accents, négation « pas de… » ignorée ; raison = phrase trouvée, jamais décochée). Côté patient : fiche PDF seule,
  sans chrono (page « Mes fiches », `#zone-mes-fiches`, `fichesAffichables`). `programme_patient_deposer` accepte une liste `fiches`
  (12 codes max, doublons et codes inconnus ignorés) : migration `supabase/migrations/portail-programme-fiches.sql`, banc
  `supabase/tests/portail-programme-fiches.test.sql`.
- **Pièges** : (1) ajouter une constante utilisée par `_exoBibCats`, `_progLire` ou `_progPortailConstruire` casse les bancs qui les
  extraient : l'ajouter aussi au prélude de `tests/helpers/fenetres-claires.mjs` ; un golden de structure qui tombe de plusieurs centaines de
  lignes = prélude incomplet, pas une vraie différence ; (2) ajouter des catégories à `FICHES_SYSTEMES` change le golden de structure du
  bilan posturo (options des listes) ; (3) `mannequin3d-parametres.test.mjs` compte les `import('./mannequin3d/index.js?v=' + APP_BUILD)`
  de `biomeca.js` ; (4) SQL de catégories : rejouer deux fois sur base jetable, y compris avec un exercice perso rattaché ; une migration
  qui remplace une fonction existante se teste avec l'ancien banc avant et après ; (5) E2E : le patient fictif doit être supprimé et la
  suppression attendue (~4 s) avant de fermer le navigateur ; (6) un SQL de plus de ~4000 caractères est tronqué par Telegram : blocs
  complets de ~1500 caractères maximum.
- **Avis de synchronisation** : l'ancienne fenêtre « saisie non envoyée » est remplacée par `_avisDiscret` (bas gauche, 12 s, fermable) et
  ne dit rien si la saisie locale est identique au serveur ou déjà gardée dans une copie `bm4-recuperation`. Aucun dialogue bloquant ne doit
  se déclencher à chaque ouverture.

## Semelle 3D — acquis (PR #363 à #368)

La **Semelle 3D** (`js/semelle3d/`, page `app.html` en iframe plein écran, import dynamique) est intégrée aux bilans sport, postural
et podopédiatrie (PR #363). Le scan n'est **jamais conservé** : le bilan enregistre les paramètres du plan, une image et un résumé
(éléments, base, recouvrement). Mode A = scan STL/OBJ/PLY/3MF + longueur du pied saisie en premier ; la latéralité est à confirmer.

- **Empreinte unique (PR #364)** : un scan de boîte creusée (mousse) devient la même empreinte qu'un pied en décharge
  (`calcul/empreinte_creusee.js`, `analyserScan(..., { type_empreinte: 'decharge'|'creusee', bords_mm })`). Les bords qui remontent
  sont gardés (`grille.murs`) : ils entrent dans le lissage du moulage mais ne changent jamais le contour de la semelle. Le plan
  enregistré porte `type_empreinte` et `bords_mm` ; « Reprendre » refuse si l'un des deux diffère. Jamais de boîte dans le logiciel
  (boîtes fictives du banc seulement) ; la confirmation d'échelle reste obligatoire.
- **Biseaux de la base « Intermédiaire » (PR #366)** : champ `biseau_lateral_deg` (45° par défaut, 0 = aucun, 15 à 75 sinon) à côté du
  biseau médial ; un plan enregistré avant ce champ est relu avec 0. Chaque biseau contourne l'arrière du talon jusqu'à son milieu
  (`BISEAU_MEDIAL.talon_pct`), les deux se rejoignent ; le rapport expose `biseau.lateral` et `biseau.talon`. Dessous = le plus haut
  des deux biseaux ; dessus et contour ne changent pas.
- **Bords dentelés = trois causes mesurées** (`calcul/base.js`) : (1) en contour lissé, les cellules du pied retirées par la régularisation
  ne sont ni pied ni mur : trous dans le champ du lissage, la hauteur du bord saute de ~2 mm (×3 avec « Relief ×3 ») ; on y remet la
  hauteur d'origine ; (2) la distance au contour, calculée depuis des cellules de 0,5 mm, est quantifiée : flou léger
  (`BISEAU_MEDIAL.lissage_mm`) ; (3) un nœud du contour glisse vers le vrai bord mais gardait la hauteur de sa cellule : correction au
  premier ordre par la pente locale. Diagnostic : relever la 1re cellule valide du bord par colonne, contour lissé puis non lissé.
- **Pièges** : (1) un test de talon sur un pied de démo ne prouve rien (sa paroi arrière est déjà basse) : utiliser une ellipse plate
  avec une cellule au niveau de référence loin devant ; (2) chaque critère d'une détection ou d'un lissage a un test où SEUL lui décide,
  sinon son sabotage passe inaperçu ; (3) un commentaire `//` placé au milieu d'une ligne `Object.freeze({ ... })` avale les clés
  suivantes ; (4) un bump de version oublie des fichiers : grepper `vNNN` (imports `?v=`, E2E, `APP_BUILD`), pas seulement
  `biomeca-vNNN` ; (5) la CI tourne en Node 22 : `node --test` avec le glob `tests/semelle3d/**/*.test.js`, sortie TAP différente
  de Node 24+ (géré par `tests/semelle3d-noyau.test.mjs`) ; (6) `tests/resultats-279.test.mjs` recharge tout `biomeca.js` à chaque
  cas : délai de 30 s (PR #365), sinon échecs intermittents de 5 s qui bloquaient la fusion ; (7) le job `push` saute la garde
  `CACHE_VERSION`, seul le job du run `pull_request` porte « ✓ CACHE_VERSION bump detected » ; (8) `/tmp` est petit sur le serveur
  de développement : rediriger `TMPDIR`.
- **Exports par pièces (PR #368, v339)** : liste `#export-format` dans l'en-tête de `app.html` : STL unique (inchangé), ZIP (un STL par pièce)
  ou 3MF multi-volumes (un objet par pièce, nom et dureté Shore du matériau). Masquée en mode « 2 pieds » (STL seul). Code :
  `calcul/pieces.js` (`piecesDeLaSemelle` : base, devant, éléments, recouvrement ; volumes fermés par intervalle [dessous, dessus] ;
  contrôles des fichiers relus), `calcul/ecrivain_3mf.js`, `zip.js` (option `chemins`), message `exporter_pieces` du worker, refus communs
  `controlerExportable`. Un trou comblé par un autre matériau reste dans la pièce de base. **Pas codés** : remplissage par zone (aucune
  valeur inventée : à calibrer par essais), réglage « Mon imprimante », export des 2 pieds par pièces ; le 3MF n'a pas été essayé dans un
  vrai logiciel de découpe. Sabotage des tests de `pieces.js` : une mutation non détectée = test à renforcer.

- **Redressement par 3 points (PR #370, v340)** : bloc « Redresser l'empreinte (3 points) » (carte 1) : talon, tête M1 et tête M5
  cliqués sur la vue de dessus ; rotation autour du talon, plan d'appui ramené à z = 0 (`calcul/redressement.js`, `vue/redressement.js`,
  option `redressement` de `calcul/recalage.js`). Refus : points à moins de 30 mm, alignés (aire < 800 mm²), M1/M5 à moins de 40 mm
  devant le talon, plan incliné de plus de 25° (seuils à confirmer par le praticien). Le plan enregistré porte `fiche.redressement` ;
  « Reprendre » refuse s'il diffère ; la latéralité est à reconfirmer et la base à refaire après redressement. Pièges : `Échap` doit
  appeler `stopPropagation` (sinon la fenêtre se ferme) ; `clone` est local au bloc hôte de `viewer.js`. **Pas codés** : détection
  automatique des points, réglage en degrés, mode « 2 pieds », torsion avant/arrière-pied, contour par points.

## Renonciation au délai de réflexion de 15 jours (semelles) — acquis (PR #372)

- **Parcours patient** : sur un devis valide, le portail propose « Je renonce au délai de réflexion de 15 jours » : case à cocher, tracé au
  doigt (canvas, PNG), bouton de validation. Ensuite « 📝 Renonciation au droit de réflexion signée le … » s'affiche sous la signature du
  devis. Aucun panneau dans l'aperçu praticien (lecture seule). Elle est indépendante de la signature du devis (ordre libre).
- **Serveur** (`supabase/migrations/renonciation-reflexion.sql`, idempotent) : table `renonciations_reflexion` (une ligne par devis
  partagé, `document_id` UNIQUE, RLS lecture `praticien_id = auth.uid()`, aucun droit d'écriture direct), trigger `renonciations_fige`
  (tout UPDATE refusé), fonctions `renonciation_signer` (patient du portail, devis non retiré et non expiré, `deja_signe` sinon, tracé
  PNG borné 200 à 150000 caractères) et `renonciations_etats_patient`. IP et date sont lues côté serveur, jamais envoyées par le client.
  Preuve : `supabase/tests/renonciation-reflexion.test.sql` (27 contrôles), `tests/renonciation-reflexion.test.mjs`.
- **Praticien** : `_chargerRenonciations` (deux requêtes : `documents_partages` du patient, puis `renonciations_reflexion`, indexées par
  `source_ref` = id du document de facturation) ; bloc `_htmlBlocRenonciation` dans la fenêtre du devis, l'impression, la liste (« 📝
  renonciation signée ») ET le détail de la notification « devis signé » (`_notifChargerSignature`). **Piège** : un nouvel affichage lié
  au devis signé doit être branché aux QUATRE endroits ; l'oubli du détail de notification n'était vu par aucun test d'extraction.
  Les harnais qui extraient `chargerDocuments` / `_htmlDocumentEmis` doivent lister `_chargerRenonciations`, `_htmlBlocRenonciation` et
  la variable `_renonciations`.
- **Vérifié** sur base réelle avec patient fictif (captures portail, liste, « Voir », impression, notification). Service workers
  `biomeca-v358`.
- **À faire avant le réel** : faire valider par un juriste la formule de renonciation et sa valeur de preuve.

## Devis manuel des semelles — acquis (PR #374)

- **Devis uniquement manuel, réservé aux semelles.** Bouton « 🧾 Générer le devis (semelles) » sous le plan de semelles 3D, onglet
  Traitements des trois bilans (sport, posturo, podopédiatrie ; ids `sp-`, `po-`, `podo-devis-semelles`). Il ouvre un BROUILLON dans
  Devis et factures (`genererDevisSemelles`) : rien n'est émis ni envoyé avant « Émettre ». Est « semelle » (`_acteEstSemelle`) un acte
  LPP (code ou `acte_reference` `LPP-…`) ou dont le titre contient semelle / orthèse plantaire. Un acte : coché d'office ; plusieurs : le
  praticien choisit ; aucun : message.
- **Devis automatique supprimé** : `_devisAuto*`, `_rdvDevis`, case `acte-sync-doctolib`, entrée de FAQ. L'import Doctolib et l'agenda ne
  créent plus aucun devis. Conservés (sans usage) : colonne `source_rdv`, table `devis_auto_parametres`, notification `devis_auto_ignores`
  (anciennes entrées), devis déjà créés. Le mail d'accès au portail ne parle plus de devis ; le mail d'essai « Un devis vous attend » part
  seulement à l'émission manuelle (`emettreDocumentCourant`).
- **PDF et e-mail** : « 📄 PDF » sur devis et facture émis (même page A4 que l'impression, titre de page = nom de fichier, via
  `imprimerDocument(id, true)`, aucune bibliothèque PDF) ; « ✉️ Envoyer par mail » sur le devis (`mailto` sans pièce jointe, renvoie au
  portail ; `_urlMailDevis`, `envoyerDevisMail`). Le passage facture non acquittée → acquittée existait déjà (règlement).
- **Pièges de tests** : un bouton ajouté dans un bilan change trois goldens (`structure-bilan-posturo-268`, `structure-pedicurie-podo-268`,
  `structure-fenetres-268` si la FAQ change) : régénérer UNE clé à la fois, jamais le fichier entier. Retirer un champ de `_validerActe`
  impose de l'ôter du test d'égalité profonde de la facturation. Pour ouvrir le brouillon en test : `nouveauDocument`, `renderDocumentsPage`,
  puis `basculerActeDocument` et cocher la case DOM.
- **Vérifié** : trois bilans en navigateur avec patient fictif, CI verte. Service workers `biomeca-v360`.
- **À faire avant le réel** : validation juridique de la formule de renonciation (délai de 15 jours) et du devis.

## Onglet Comptabilité — acquis (PR #376)

- **Onglet « 🧾 Comptabilité »** (page `pg-comptabilite`, barre du haut, pour tous les praticiens) : chiffre d'affaires des factures
  ÉMISES, en lecture seule, sans SQL. Granularités jour / semaine / mois / année, comparaison à la période précédente, répartition par
  catégorie (bilan / bilan + semelles / semelles / pédicurie / autres) et par acte, mois forts, graphiques en SVG maison.
- **Règles de calcul** : CA daté à la date de facture (`date_document`) ; part Sécu incluse avec détail patient / Sécu ; catégories
  déduites du code et du titre de l'acte, réglage modifiable (`praticiens[0].comptaCategories`, via `savePraticiens`). La ventilation par
  ligne (`_comptaVentiler`) doit TOUJOURS sommer à `total_cents` (aux plus grands restes). Pas de TVA.
- **Exports** : CSV des factures émises et acquittées (séparateur `;`, virgule décimale, BOM, cellule débutant par `= + - @` préfixée
  d'une apostrophe) ; impression groupée = UN document imprimable par période, une facture par page (`_htmlPageImpressionLot`).
- **Pas fait** : pas de ZIP de PDF (le PDF est l'impression navigateur ; un PDF par facture exigerait une bibliothèque, non ajoutée sans
  accord) ; **avoirs absents de la base** (aucun avoir n'est déduit du CA) ; pas de TVA.
- **Pièges** : charger les factures par pages de 1000 (`limit`/`offset`, plafond PostgREST) ; un nouvel onglet clair s'ajoute à
  `PAGES_CLAIRES` de `tests/palette-bilans.test.mjs` ; fonctions `_compta*` testées par extraction (`tests/comptabilite.test.mjs`).
- **Vérifié** : CI verte, suite complète 2378 tests. Service worker `biomeca-v361`.

## Mise en service et abonnements Stripe — acquis (PR #378 ; branches Stripe/landing non fusionnées)

- **Règle commerciale** : plus de licence à 299 €. Mensuel = « mise en service » ponctuelle de 150 € dans le même lien de paiement que la
  formule (payée UNE seule fois) ; annuel = mise en service offerte. Un client qui se résilie puis revient, ou change de formule dans le
  logiciel, utilise les liens « sans mise en service » (`sansLicence` de `prepare-module-change`).
- **Webhook** : `stripe-webhook` reconnaît la formule par l'identifiant du PRODUIT de la ligne (`PRODUCT_MAP`, ordre Essentiel, Sport, Duo,
  Duo Sport, Intégral), jamais par `price_…` ; tout abonnement payé met `licence_payee` à `true` (la mise en service n'est plus un critère
  d'accès). Retirer une ligne d'un lien sans adapter le webhook = client qui paie mais reste bloqué.
- **Affichage** : un abonné qui paie pendant son essai n'a plus le bandeau d'essai (`userData.formule` prime sur `trial_start`) ;
  `_libelleFormuleAbonne` affiche la formule en clair. Landing et fenêtre de formule (`msRenderCards`) annoncent les mêmes montants :
  ne jamais afficher un prix qui diverge des liens de paiement.
- **Pièges** : l'« annuel » est facturé PAR MOIS (engagement 12 mois), pas en un paiement annuel ; l'identifiant de produit/tarif se
  copie-colle, jamais à la lecture d'une capture (l / I) ; les liens et produits `test_` ne partent JAMAIS en production (branche
  préfixée « TEST, ne pas fusionner ») ; les clés Stripe vivent seulement dans les secrets Supabase, jamais dans le dépôt ni dans un
  échange ; le portail client Stripe (`_stripePortalUrl`) doit pointer vers le compte de production.
- **Pas fait** : bascule vers le compte Stripe de production (liens, produits, webhook, secrets) ; archivage de l'ancienne licence ;
  validation juridique de la renonciation et du devis avant le premier client réel.
- **Vérifié** : tests par extraction (`tests/stripe-mise-en-service.test.mjs`, `tests/landing-mise-en-service.test.mjs`,
  `tests/affichage-abonne-apres-paiement.test.mjs`) ; paiements, résiliation et réabonnement rejoués en mode test.

## Bilan ostéopathie, lot O1 — acquis (PR #380)

- **Contenu** : carte Ostéopathie active (Initial / Contrôle, mêmes garde d'abonnement que les autres bilans, pas de garde de module),
  bandeau « en cours » (Continuer / Abandonner / Finaliser), archives « Ostéo Initial / Contrôle N » (Ouvrir, ✕), 9 onglets dont 3
  fonctionnels : 1 Accueil (âge d'après la fiche, rappels légaux, consentement, mineur, nourrisson < 6 mois, avis cervical),
  2 Anamnèse, 3 Drapeaux (rouges dont 5 « à évaluer en priorité », jaunes, orange, bleus, noirs, STarT Back). Onglets 4 à 9 : « pas
  encore disponible ».
- **Architecture** : `js/bilan-osteo.js` (script classique chargé APRÈS `js/biomeca.js`, partage ses globales) ; logique pure en tête
  (`_osteo*`), puis gabarit, puis cycle de vie (`creerBilanOsteo`, `ouvrirBilanOsteo`, `finalizeBilanOsteo`, `saveOsteoBilan`…).
  Données dans le blob patient : `bilanDataOsteo`, `bilansOsteo[]`, `currentBilanOsteoSousType`. Pas de copie dans la table
  normalisée `bilans` (son CHECK sur `module` exige un SQL).
- **Garde-fous** : `saveOsteoBilan` refuse d'écrire tant que le DOM n'est pas chargé et en mode consultation ; sauvegarde automatique
  1 s, capture avant de quitter, verrouillage d'inactivité ; aucun dialogue bloquant à l'ouverture.
- **Pièges** : une nouvelle ligne de liste de bilan doit recevoir sa classe propre dans les TROIS règles de taille du thème clair
  (`.bl-ligne`, `.bl-ligne button:not(.bl-x)`, `.bl-ligne > span`), sinon elle s'affiche plus petite ; `npx prettier --write` sur un
  chemin explicite IGNORE `.prettierignore` (ne jamais le passer sur `js/biomeca.js` ni `css/biomeca.css`) ; un nouveau bilan impose
  d'ajuster `palette-bilans` (comptes `var()`, `PAGES_CLAIRES`) et `fenetres-claires-268` ; bloc CSS neuf avant la première
  « Refonte premium » ; Chromium laisse des fichiers `core.*` à supprimer après un E2E.
- **Pas fait** : onglets 4 à 9, schéma corporel, FABQ / CSI / Örebro, rapport et courrier, signature du consentement, dictée,
  publication au portail. **À régler avant la production** : l'usage commercial du texte du questionnaire STarT Back exige l'accord
  de son titulaire (version française non modifiable) ; à défaut, vider `OSTEO_SBT_TEXTES`.
- **Vérifié** : CI verte, suite complète 2428 tests, E2E ostéo 2/2. Service worker `biomeca-v368`.

## Bilan ostéopathique, lots O2a, O2a-bis, O2b, O2c — acquis (PR #382, #383, #384, #385, #387)

- **Onglets livrés** : 4 Observation (signes vitaux, attitude/marche, lever de chaise, équilibre unipodal, résumé des autres bilans en
  lecture seule), 5 Examen (14 régions, mobilité active ET passive par mouvement avec fin de course, palpation segmentaire [C],
  clusters de tests), 6 Mesures (NPRS + PSFS en lecture seule, voir ci-dessous), bouton « i » d'infobulle sur chaque test.
  Onglets 7 à 9 : livrés ensuite par O3a, O3b, O3c (section suivante).
- **14 régions** (O2a : cervical, lombaire, bassin/sacro-iliaque, épaule ; O2b : hanche, genou, cheville, pied, coude, poignet/main,
  thorax et côtes, ATM, neurologie, neurodynamique) : **150 tests, 35 pathologies** (`OSTEO_REGIONS`, `OSTEO_PATHOLOGIES`,
  `OSTEO_SESP` → Se/Sp/source/qualité par test).
- **Par test** : sensibilité/spécificité avec la source (« non établie » si aucun chiffre lu, jamais inventé) ; étiquette de preuve [A]
  [B] [C] ; côté D/G/bilatéral ; douleur reproduite ; commentaire. **Test témoin** = meilleur rapport de cotes diagnostique (DOR =
  LR+/LR−), affiché « TEST TÉMOIN · » en tête de région ; **suite proposée** (témoin positif → spécificité décroissante, négatif →
  sensibilité décroissante), suggestion modifiable, jamais de diagnostic. **Clusters** (Laslett sacro-iliaque ≥ 3/5, Park épaule 3/3,
  Wainner cervical 4/4, Cook myélopathie ≥ 3/5) : compteur « X sur N testés », « non fait » ne compte jamais, un cluster incomplet
  n'est pas concluant.
- **Bouton « i »** : `OSTEO_DESCRIPTIONS` (150 descriptions « position du patient / manœuvre / positif si… »), survol (mouseover/mouseout)
  et clic/appui (bascule), clavier (focusin/focusout, Échap), `aria-label`, bulle en `position:fixed` (insensible au défilement).
- **Onglet 6 « Mesures » (O2c)** : lecture seule — récapitule les mesures déjà saisies en Anamnèse (`os_nprs_*`, `os_psfs_*`), aucune
  nouvelle clé ni double saisie. NPRS : 4 intensités affichées, variation sur « Actuelle ». PSFS : score moyen + variation activité
  par activité (1↔1, 2↔2, 3↔3). Variation depuis le bilan Initial (`bilansOsteo[0]`) : delta signé + flèche + sens (« amélioration /
  aggravation / inchangé »), bandeau vert au seuil MCID — NPRS **−2 pts** (Ostelo 2008, Spine), PSFS **+2 pts** (Stratford 1995 MDC ;
  Abbott & Schmitt 2014, JOSPT), vérifiés en ligne. Premier bilan → « pas de variation ». NDI/ODI/QuickDASH **non embarqués** (licence).
  Note en tête : « ces mesures se remplissent dans l'onglet Anamnèse ».
- **Architecture** : `js/bilan-osteo-examen.js` (régions, Se/Sp, pathologies, descriptions, gabarits `_oxTest`/`_oxRegion`,
  `_osteoInfobulle`) ; `js/bilan-osteo.js` (`OSTEO_ONGLETS`, cycle de vie, montage de page, câblage du bouton « i »). Données dans le
  blob patient (`bilanDataOsteo`, `bilansOsteo`), PAS la table `bilans`.
- **Pièges** : une Se ou une Sp à 100 % donne un DOR infini → jamais test témoin (effet de petit effectif) ; une plage
  (FADIR 94-99) ou une valeur isolée s'affiche telle quelle, jamais témoin ; `mouseenter`/`mouseleave` non remontants (Safari) →
  utiliser `mouseover`/`mouseout` ; les variables CSS n'existent pas toutes (`--fond` n'existe pas, utiliser `--card`) ; ne jamais
  commiter `_hote_test.html` (page de test semelle 3D, hors version). Chiffres à recouper restés « source secondaire » : Wainner 2003,
  DC/TMD arthrose, fractures de côte.
- **Vérifié** : suite complète 2613 tests, CI verte, E2E ostéo (observation, cluster, rechargement, mobile), 8 sabotages tués
  (`/root/projets/VERTICY/sabotages/osteo-bouton-i/lancer.py`) + 17 sabotages O2c (`/root/projets/VERTICY/sabotages/osteo-o2c/lancer.py`),
  validé à l'écran par Joël.
- **Pas fait** : O3 (synthèse, traitement, programme `os`), O4 (rapport, courrier, portail, comparaison), O5 (pédiatrie),
  O6 (dictée IA après HDS), schéma corporel. **À régler avant la production** : accord Keele (STarT Back) sinon vider
  `OSTEO_SBT_TEXTES` ; licences NDI/ODI/QuickDASH/FABQ/CSI/Örebro avant de les embarquer.

## Bilan ostéopathique, lots O3a, O3b, O3c, O3d — acquis (PR #389, #390, #391, #392)

- **Onglets livrés** : 7 Synthèse (O3a), 8 Traitement (O3b), 9 Programme (O3c) ; O3d ajoute la proposition automatique des exercices.
  Les 9 onglets sont actifs (`prevu` retiré de `OSTEO_ONGLETS`). Code : `js/bilan-osteo-o3.js` (O3a, O3b, O3c, O3d), câblage dans
  `js/bilan-osteo.js` (`contenus[]`, `_osteoMajAffichages`).
- **O3a Synthèse** : hypothèse principale + différentielles (`OSTEO_SYNTHESE_CATEGORIES`, 14 catégories), dysfonctions somatiques
  (CIM-10 M99, `OSTEO_SYNTHESE_DYSF_TYPES`), sévérité-irritabilité-nature (Maitland, dose suggérée par `_osteoDoseSuggest`), pronostic,
  décision, reprise en lecture seule des drapeaux jaunes (`OSTEO_DRAPEAUX_JAUNES`, ids à garder synchronisés avec l'onglet 3).
- **O3b Traitement** : séances répétables (champ caché `os_tr_nb`, max `OSTEO_TR_MAX` = 10 ; le bouton d'ajout émet un événement `input`
  pour déclencher la sauvegarde auto ; une séance renseignée au-delà du compteur reste visible), techniques
  (`OSTEO_TR_TECHNIQUES`), contre-indications (`OSTEO_TR_CONTRE_INDICATIONS`), garde-fous HVLA (consentement, avis médical si HVLA
  cervicale), réévaluation, effets indésirables.
- **O3c Programme** : le bloc « Programme du patient » de `biomeca.js` (`_progHTML/_progLire/_progEcrire/_progMaj/_progMonter`,
  `_podoCircuitsHTML(pref, bilan)/_podoCircuitsLire(pref)/_podoCircuitsEcrire(c, pref)`) est généralisé au préfixe **`os`** (ids
  `os-prog-*`, `os-circ-*`, `os-c1-ex1-libre`, `name="os-jours-*"`). Sans la liste « réathlétisation sport » pour `os`. Début par défaut =
  lendemain de `os_date_consult` (`_progDateBilan`). Données hors `.osteo-field` : `programmes`, `joursCircuits`, `circuitsOs` dans
  `bilanDataOsteo`, lues par `_osteoLireProgramme(d)` (dans `saveOsteoBilan`) et restaurées par `_osteoEcrireProgramme(d)` (dans
  `loadOsteoBilan`, qui rappelle `_progMaj('os')` en dernier). Garde : sans bloc monté (`#os-programmes-wrap`), ni lecture ni écriture.
- **Bibliothèque d'exercices** : 9 catégories étiquetées `osteo` dans `FICHES_SYSTEMES` (visuel, vestibulaire, pied, mandibulaire,
  terrain, chaînes, posturale, articulaire, respiration posture). `_exoBibCats('osteo')` retombe sur cette liste tant que la base
  Supabase n'étiquette aucune catégorie `osteo` (sinon liste vide en production). Pas de script SQL passé : la base n'est pas touchée.
- **O3d Proposition automatique** : bouton « ✨ Proposer les exercices des circuits » (même mécanisme que sport/posturo/podo, aperçu avant
  « Appliquer »). `_osteoAutoContexte(d, patient)` (fonction pure) construit le contexte du moteur `js/mannequin3d/exercices-auto.js`
  (ajout seulement : champ `equilibre`, motif vestibulaire). Règles validées par Joël : unipodal < 30 s ou écart D/G > 5 s
  (`OSTEO_UNIPODAL_MAX_S`, `OSTEO_UNIPODAL_ECART_S`) → rééducation du pied + posturale ; Romberg latéralisé ou hypothèse « vertige
  cervical » / « céphalée cervicogène » (principale ou différentielle) → vestibulaire (utricules) ; Romberg antériorisé → visuel ; test
  ATM positif → mandibulaire ; pied et chaînes lus dans le bilan postural du patient (`bilanDataPosturo`) ; respiration toujours.
  Nouveaux champs d'Observation : `os_obs_unipodal_d_yf`, `os_obs_unipodal_g_yf`, `os_obs_romberg` (normal/anterieur/lateralise),
  `os_obs_romberg_cote`. Pas de règle réflexes, nerfs crâniens, terrain (absents du bilan ostéo).
- **Pièges** : bump de version = `service-worker.js` + `APP_BUILD` + `BUILD` (mannequin3d/parametres.js) + tous les `?v=vNNN`
  (grep `vNNN` dans js/ et tests/ avant la suite) ; `_exoAutoPref(bilan)` remplace les ternaires sp/pd/po (ne pas les réintroduire) ;
  le test « aucun champ en double » de o2a exclut les suffixes `_romberg` ; `prettier --write` sur les fichiers touchés avant de pousser
  (CI : `prettier --check` sur `js/bilan-osteo*.js` et tests).
- **Vérifié** : suites complètes 2663 puis 2701+ tests verts, CI verte, parcours navigateur sans connexion (bloc `os`, aller-retour
  lecture/écriture, bouton Proposer + Appliquer : 11 ajouts). Sabotages : `/root/projets/VERTICY/sabotages/osteo-o3a|o3b|o3c|o3d/lancer.py`
  (22/23 pour O3c, 26/26 pour O3d). E2E Playwright non rejoué (Supabase ne répond pas au login). Rendu visuel de l'onglet 9 non contrôlé
  par capture : à valider à l'écran par Joël.
- **Pas fait** : silhouette 3D du mannequin morphostatique (onglet 4, lecture seule), publication du programme au portail (O4), rapport
  ostéo (reprendra unipodal/Romberg), O5 (pédiatrie), O6 (dictée IA après HDS).

## Bilan ostéopathique O4, courriers, mail, tampon, avis, publication au patient — acquis (PR #407 à #415)

- **Courrier à un confrère** : ostéo (O4b, `js/bilan-osteo-courrier.js`) ; sport, posturo, pédicurie, podopédiatrie
  (O4d, `js/courrier-confrere.js`, `CC_MODULES`, 3 modes de découpage `titres` / `sections` / `enveloppes`).
  Une case par section ; **règle : rien n'est exclu d'office** (mentions internes, notes, photos) : décoché par défaut mais
  cochable par le praticien. Le CSS `.rp-*` du rapport est réinjecté (`_ccCssApp`) pour que les photos restent côte à côte.
- **« Envoyer un mail »** (#408) : fenêtre destinataire / objet neutre / message libre, sur tous les bilans.
- **Facture** (#409, #410) : tampon rouge « ACQUITTÉE » ou bandeau « NON RÉGLÉE » ; avis « facturation électronique » avec dates
  officielles. Points ouverts : échéance de facture absente de la base ; texte de l'avis à faire valider par l'expert-comptable.
- **« Publier au patient »** (#407, #414, `js/publier-patient.js`) : sur les 5 bilans, deux boutons (rapport, courrier).
  Rapport : fenêtre « Que voulez-vous montrer à … ? » avec une case par section, aperçu intégré (même fonction `_pubConstruire`
  que le document publié), avertissement. Notes du praticien et sections de photos décochées par défaut, jamais retirées d'office.
  Courrier : cases du courrier + confirmation avec avertissement. Chaque publication ajoute une ligne (historique conservé).
  Ne pas ajouter de balise à `index.html` (structure #268 figée) : le bouton du rapport ostéo est inséré par script.
- **Purge RGPD** (#415) : « Supprimer ce patient » supprime aussi le dossier `patient-documents/<id fiche>/` (`deletePatientDocumentsPublies`,
  `js/storage.js`), AVANT la ligne `patients`. Politique SQL `pd_praticien_delete` (migration `portail-purge-documents-publies.sql`,
  appliquée sur Supabase). Les fichiers de patients déjà supprimés avant ce correctif restent orphelins (inventaire à faire).
- **Tests** : `npm run test:rapide` (sans le noyau 3D, ~5 min) pour le quotidien ; suite complète (~18 min) avant chaque PR.
  Un test réel (patient FICTIF, compte portail de test) valide la publication ; le nettoyage ne peut pas retirer les comptes
  techniques de patient (aucune action « supprimer » dans `patient-compte`).

## Questionnaire d'anamnèse ostéo (adulte et enfant) — acquis (PR #417, #418)

- **Déclenchement** : un RDV dont le motif contient « ostéo » (motif de l'agenda « Consultation ostéopathique » ou libellé Doctolib,
  `_rdvEstOsteo`) envoie toujours `questionnaire_demander(..., p_type => 'osteo')` ; **le serveur choisit selon l'âge** : adulte (ou
  date de naissance vide) → type `osteo`, mineur → type `osteo_enfant`. Visible tout de suite (`visible_des` vide), au lieu de J-3 pour
  les autres types. Les autres RDV et les types `adulte` / `enfant` (podologie) sont inchangés. Repli : si le SQL n'est pas posé
  (fonction à 4 paramètres absente), le client retombe sur l'ancien appel plutôt que d'échouer.
- **SQL** (`portail-questionnaire-osteo.sql`, `portail-questionnaire-osteo-enfant.sql`, collés par le praticien admin) : CHECK du type
  (4 valeurs, ancienne contrainte retirée par catalogue), `questionnaire_valider` (liste blanche par type : `o_txt`, `oe_txt`, clés
  `osteo_*`, `enf_*`, bornes `terme_sa` / `age_marche_mois`), `questionnaire_demander` à 4 paramètres (l'ancienne signature est supprimée).
  Rejouable sans erreur.
- **Modèles** (`patient/questionnaire-modele.mjs`) : `OSTEO` (adulte) et `OSTEO_ENFANT` (8 sections, parent qui répond, tout facultatif,
  rien masqué selon l'âge ; message « appelez le 15 » dans l'introduction, `patient/patient.js`). Contenu de l'enfant validé par le praticien.
- **Intégration au bilan ostéo** : bouton « Intégrer le questionnaire » dans l'onglet Anamnèse du bilan en cours seulement
  (`_FICHE_PREFILL.osteo`, `_QST_ANCRES.osteo`, `_qstPlan` branche `module === 'osteo'`). Ne remplace jamais la saisie du praticien
  (ajout daté) ; ce qui n'a pas de case va dans « Attentes du patient » (`os_attentes`), jamais dans les notes du praticien.
  L'enfant a des **champs dédiés** `os_enf_*` (bloc « Enfant », affiché seulement si `os_mineur`) dans l'anamnèse
  (`_osteoHtmlAnamnese`) et dans le rapport (`_orEnfant`).
- **Pièges** : ne pas ajouter de balise à `index.html` (#268) ; bumper `verticy-patient-vN` dans `patient/sw.js` et ses 3 tests quand
  `patient/` change ; l'identité test se crée par « Nouveau patient » (champ naissance obligatoire).
- **Tests** : `tests/questionnaire-osteo.test.mjs`, `tests/questionnaire-osteo-enfant.test.mjs`, E2E `tests/e2e/questionnaire-osteo*.spec.ts`.
  Test réel (patient FICTIF, vraie base de test) : RDV → réponse côté patient → intégration → suppression complète (0 / 0 / 0).
  Points ouverts : O6 bloquée tant que l'hébergeur HDS n'a pas répondu ; e-mails en boîte d'essai.

## Comptabilité de la société Verticy et CRM (administrateur contact@verticy.fr) — lots B, C, D et E

- **À ne pas confondre** : l'onglet « Comptabilité » existant est celui du PRATICIEN ; la comptabilité de la SOCIÉTÉ est « Compta Verticy » (admin seul, lot D). Cadrage : `documents/Cadrage_CRM_Compta_Verticy_BROUILLON.md`.
- **Décisions de Joël (30/12/2026)** : Stripe ÉMET les factures (Stripe Billing les crée déjà ; une 2e facture Pennylane = doublon), Pennylane reçoit et rapproche ; avoirs = notes de crédit Stripe, remboursement manuel après confirmation, motif obligatoire, journal d'audit ; coordonnées clients COPIÉES en base ; CA = abonnements + mise en service 150 €, EUR, TVA 20 % (HT = TTC/1,2), par date de paiement ; export Pennylane CSV puis API ; tout en mode test Stripe jusqu'à la production + HDS. À faire confirmer par l'expert-comptable.
- **Lot B (PR #421)** : migration `supabase/migrations/compta-verticy-a-donnees.sql` (tables `clients_verticy`, `paiements_verticy`, `factures_verticy`, `avoirs_verticy`, montants en centimes, RLS : lecture admin seul via `est_admin_verticy()`, écriture admin limitée aux coordonnées clients, aucune suppression/modification d'écriture comptable). Webhook `stripe-webhook` : `invoice.paid`, paiement unique Checkout, `charge.refunded` (`compta.ts` : `ventiler`, lecture des deux formats d'API Stripe), jamais bloquant pour l'activation. Test SQL `supabase/tests/compta-verticy-a-donnees.test.sql` (29 contrôles). Test réel mode test 30/12 : 220 € → 183,33 HT + 36,67 TVA, puis remboursement.
- **Lot C** : onglet « 👥 CRM » (`js/crm.js`, page `pg-crm`, bouton `tn-crm` masqué hors admin) : liste (e-mail, nom, ville, formule, début, statut, total net réel/test), recherche, fiche (coordonnées modifiables, SIRET 14 chiffres, historique des paiements), bouton « Export » CSV clients et « Export des paiements » (`;`, BOM, cellule `=` neutralisée). Lit `clients_verticy`, `paiements_verticy` (RLS) + `admin-users list`. Aucune donnée patient. Tests `tests/crm-verticy-lot-c.test.mjs`.
- **Pièges** : le webhook de TEST déployé est la version « par produit » (branche Stripe non fusionnée) + lot B ; celle de `main` utilise les `price_…` : réaligner à la bascule. Script de déploiement : joindre aussi `compta.ts` (le script du skill n'envoie que `index.ts`/`deno.json`). Les factures Stripe de test antérieures au lot B ne sont pas dans nos tables. Les tunnels `trycloudflare` étaient en panne le 30/12 : utiliser un tunnel nommé + sous-domaine, à supprimer après.
- **Lot D (PR #423, v405)** : onglet « 📈 Compta Verticy » (`js/compta-verticy.js`, page `pg-compta-verticy`, bouton `tn-compta-verticy` masqué hors admin), lecture seule de `paiements_verticy` : CA net HT par mois / trimestre / semestre / année (TVA 20 % et TTC en dessous), remboursement compté à sa date, trois camemberts (formules, abonnement / mise en service, engagement), interrupteur Réel / Test (jamais mélangés). Mise en service reconnue par le libellé « mise en service » ; la liste `CV_PRIX_MISE_EN_SERVICE` est vide : à remplir avec les identifiants de prix du compte de production à la bascule. Tests `tests/compta-verticy-lot-d.test.mjs`. Un test qui interdit un mot dans le source doit d'abord retirer les commentaires.
- **Piège cache** : Cloudflare garde en cache jusqu'à 4 h les fichiers d'une adresse déjà visitée (ancienne version servie). Pour une prévisualisation : serveur local avec `Cache-Control: no-store` ET nouvelle adresse ; `cf-cache-status` doit valoir BYPASS.
- **Lot E (PR #425, v406)** : bouton d'export dans « Compta Verticy » (`cvCsvVentes`, `js/compta-verticy.js`) : un CSV « ventes » (une ligne par paiement ou remboursement, 11 colonnes : date, type, client, e-mail, formule, engagement, HT, TVA, TTC, mode, réf. Stripe), sur l'année affichée, réel par défaut / test en option (lignes « TEST », nom `Verticy-ventes-<année>-<reel|test>.csv`), remboursements en négatif à leur date, fichier vide = message sans téléchargement. Format générique à confirmer par l'expert-comptable. Aucune migration SQL. Tests `tests/compta-verticy-lot-e.test.mjs`.
- **Piège CSV (PR #426, v407)** : la neutralisation d'un tiret en tête (`'-…`) transformait un montant négatif (`-183,33`) en texte. Règle commune à `_crmCsvCellule` et `_cvCsvCellule` : un montant au format `-123,45` reste un nombre ; tout autre texte commençant par `= + - @` (ou tabulation / retour chariot) reste neutralisé.
- **Lot F2 (PR #428, v408)** : le webhook `invoice.paid` enregistre aussi la facture dans `factures_verticy` (`enregistrerFacture` dans `index.ts`, ligne bâtie par `ligneFacture` dans `compta.ts`) : n°, PDF, page Stripe (`hosted_url`), TTC, date, `mode_test`. Idempotent (`stripe_invoice_id` unique, `ignoreDuplicates`), jamais bloquant, facture sans PDF ni n° enregistrée quand même. Migration `supabase/migrations/compta-verticy-f2-factures-stripe.sql` (à coller AVANT de déployer la fonction) : numéro unique avec `mode_test` (un n° de test ne bloque pas un n° réel), liens `https://` imposés par la base. Fiche CRM : bloc « Factures » (`_crmHtmlFactures`), liens cliquables seulement en https, `rel="noopener noreferrer"`. Pas de rattrapage des factures antérieures ; un achat sans facture Stripe (mise en service) n'a pas de facture. Tests : `tests/compta-verticy-f2.test.mjs`, `supabase/tests/compta-verticy-f2-factures.test.sql`.
- **Piège** : le `sed` du bump de version touche une vingtaine de fichiers (tests et `js/mannequin3d/*` qui citent la version) : normal. Un test E2E qui échoue doit d'abord être rejoué sur `main` pur (plusieurs échouent déjà là-bas, de façon irrégulière) avant d'accuser le lot.
- **Pas fait** : API Pennylane/Stripe (F1, envoi automatique), avoirs (G). La fonction déployée doit être redéployée (avec `compta.ts`) pour que F2 agisse.

## Coordonnées obligatoires du praticien (lot 1, PR #431, v410)

- **Principe** : les coordonnées (statut libéral/société, prénom, nom, raison sociale, adresse, code postal, ville, pays, téléphone, SIRET, TVA facultative) sont saisies par le praticien et copiées dans `clients_verticy`. Écran bloquant `js/coordonnees.js` (chargé AVANT `biomeca.js`) déclenché par `checkAccessStatus` avant tout `tryStartTrial` ; bloc « Mes coordonnées » inséré dans Mon compte par le script (la structure de la fenêtre est figée par les tests #268).
- **Serveur** : Edge Function `coordonnees-client` (`lire` / `enregistrer`, JWT du praticien, comptes patients refusés, `verify_jwt=false`) ; validation et Luhn du SIRET dans `_shared/coordonnees-v1.ts` ; écriture par `coordonnees_enregistrer` (service_role seul), règle « complet » unique `clients_verticy_complet`. Migration `supabase/migrations/coordonnees-clients-verticy.sql` (à coller AVANT le déploiement des fonctions) ; journal `clients_verticy_journal` en insertion seule (triggers ligne ET TRUNCATE), alimenté par un trigger sur toute modification de `clients_verticy`, acteur = e-mail.
- **Interrupteur** : secret Supabase `COORDONNEES_OBLIGATOIRES=oui`. ÉTEINT par défaut : aucun blocage (écran, `start-trial`, `prepare-module-change`). Allumé : `start-trial` et `prepare-module-change` répondent 403 `coordonnees_manquantes` sans coordonnées complètes, et REFUSENT aussi si la lecture échoue (jamais ouvert par erreur). Administrateur et comptes patients exemptés.
- **Webhook Stripe** : `clientVerticyId` retrouve d'abord la fiche par `stripe_customer_id`, puis par `user_id`, puis par e-mail non rattaché, et y rattache le `cus_…` sans écraser les coordonnées saisies (l'insertion d'un second exemplaire violait l'unicité de `user_id`).
- **Limites** : le blocage d'un compte existant déjà payé est dans l'application (écran), pas dans la base (RLS inchangée) ; un lien de paiement Stripe utilisé directement n'est pas bloqué ; si le service des coordonnées est en panne ou hors connexion, l'écran laisse passer (le serveur garde l'essai et le paiement).
- **Tests** : `tests/coordonnees-lot1.test.mjs` (33, dont le webhook par extraction de `clientVerticyId` et les Edge Functions sur base simulée), `supabase/tests/coordonnees-clients-verticy.test.sql` (base jetable, rejouable). Preuve par sabotage : 16 sabotages SQL et 17 sabotages de code détectés après ajout des tests manquants.
- **Piège E2E** : en page de test, passer `serviceWorkers: 'block'` et simuler Supabase par `page.route` ; pour un aperçu visible par Joël, l'environnement de travail d'Hermes est isolé du serveur SSH : envoyer des captures plutôt qu'un tunnel.

## Fin de tâche : mise à jour de la documentation

À **chaque fin de tâche** (ou lot de tâches), mettre à jour **CLAUDE.md** (règles et
pièges appris) **et la roadmap locale** (§0 : fait, en cours, à faire, dettes). Consigne
du praticien. CLAUDE.md passe par une PR dédiée, sans donnée personnelle ni citation des
documents locaux ; la roadmap reste locale (`.git/info/exclude`).

## Supabase — acquis de l'audit du 19/10/2026

- **Jamais `auth.admin.listUsers()` sans pagination** : une seule page de 50 comptes. Utiliser
  `lireToutesLesPages` (`supabase/functions/_shared/pagination.ts`), qui lève une erreur au
  lieu de rendre une liste tronquée. Même règle pour toute lecture PostgREST (plafond 1000).
- **Champs d'abonnement de `user_data`** (`licence_payee`, `formule`, `engagement`,
  `date_debut_abonnement`, `stripe_customer_id`) : protégés par un trigger UPDATE **et** un
  trigger INSERT ; le praticien n'a pas de policy DELETE sur sa ligne. Un trigger qui ne
  couvre qu'une opération laisse la porte ouverte par les autres (DELETE puis INSERT).
  Toute fonction `SECURITY DEFINER` fixe son `search_path`.
- **Supprimer un patient** supprime aussi sa ligne cloud `patients` (par `_cloudId`, les
  bilans suivent en cascade). Aucune purge automatique des lignes déjà orphelines.
- **Fonctions Edge** : `stripe-webhook` est en `verify_jwt = false` (Stripe n'envoie aucun
  jeton Supabase ; la signature est vérifiée dans la fonction). Conserver le `verify_jwt`
  existant des autres fonctions au redéploiement. Le plafond du chat d'aide est un
  incrément SQL atomique (`help_chat_incrementer`), jamais lecture puis écriture.
- **Migrations SQL** : un fichier de `supabase/migrations/` n'agit pas à la fusion ; il est
  appliqué à la main sur la base, puis **revérifié par un test réel** (tentative de
  l'attaque, pas seulement la lecture du fichier).
- **Validation de la fiche patient** : `validerFichePatient` (date de naissance non future,
  poids 1–400 kg, taille 20–260 cm, e-mail) à la création **et** à la modification.

## Chantiers produit à venir (hors modules 3D)

Aucun n'est commencé ; chacun exige un plan en lecture seule et l'accord du praticien.

- **Portail client / patient** : devis, factures, rapports ; accès par code envoyé par
  e-mail ; exercices vidéo avec chronomètre et validation quotidienne ; retour d'évolution
  au praticien ; messagerie patient ↔ praticien. L'hébergement HDS est acquis (accord
  avec l'hébergeur) : le portail se construit avec des **patients fictifs** ; aucune donnée
  réelle avant la bascule HDS effective. RLS côté patient (un patient ne voit que son
  dossier), consentement et journal d'accès d'abord.
- **Facturation des actes** de pédicurie et de podologie : prestations remboursées (lettre-clé
  POD, AMP, orthèses plantaires) avec leurs modes de remboursement, **actes personnalisés**
  (titre et montant choisis), **sans TVA** (exonération, mention à valider). Les tarifs et
  cotations sont des **données datées, sourcées et modifiables** (ils changent par avenant à
  la convention), **jamais codés en dur ni devinés** : source officielle citée.
  Numérotation continue sans trou.
- **Accès cabinet** (tâche #120, spec validée) : un abonnement = un cabinet = une patientèle
  partagée ; un seul titulaire ; un siège assistant (permanent) et un siège remplaçant
  (quota de 12 semaines par an, année glissante) ; accès ouvert/fermé par interrupteur, sans
  supprimer de compte ; message d'accès fermé distinct de « mot de passe incorrect » ;
  l'existence d'une adresse sur un autre cabinet n'est jamais révélée au titulaire. Prérequis :
  chargement cloud (#102), journal des accès (#136), hébergement HDS. Aujourd'hui tout est
  filtré par `user_id` (pas de notion de cabinet en base).
- **Mannequin 3D** (coches de dysfonction qui déforment le mannequin ; rapport avec les
  4 vues face, dos, profil D, profil G) et **scan 3D du pied au téléphone + conception de
  semelles** (types, éléments STL avec matériau, épaisseur, dureté Shore, export STL unique,
  axe de Henke) : règles techniques dans « Modules 3D à venir ». Le scan au téléphone est
  faisable (autres acteurs le proposent) mais sa technique est à valider par un essai ; il
  n'est pas un dispositif médical : contrôle d'échelle obligatoire.

## Conventions de code

- Préfixe `_` pour tout symbole volontairement inutilisé — arguments, variables
  et variables de `catch` (les trois motifs sont configurés dans `eslint.config.js`).
  Pas de code mort masqué (`void x;`) : on le retire.
- Commentaires en français, référencés au numéro de tâche. Pas de nom de
  personne dans les commentaires (dépôt public) : « praticien ».
