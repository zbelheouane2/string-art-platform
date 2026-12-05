# Sécurité : bilan des 27 points (5 décembre 2026)

Vérification point par point du dépôt, après l'audit du 25 novembre (PR 15).
Légende : **OK** déjà en place · **Corrigé** dans la PR du 5 décembre · **À faire (propriétaire)** · **Sans objet**.

| # | Point | État | Ce qui a été vérifié ou fait |
|---|-------|------|------------------------------|
| 1 | Historique Git nettoyé | OK | 169 commits, 24 branches analysés : aucune clé, aucun mot de passe réel, aucun fichier `.env`. Rien à réécrire. |
| 2 | Clé fuitée changée | À faire (propriétaire) | Aucune clé trouvée dans le code ni l'historique. Si une clé a été montrée ailleurs (conversation, capture d'écran, message), la changer chez le service concerné (voir plus bas). |
| 3 | Zéro clé dans le code | OK | Les seules valeurs écrites sont publiques (identifiant du pixel Meta, adresse e-mail, WhatsApp) ou de développement (`dev-token`). |
| 4 | Variables d'environnement | OK | Secrets lus dans l'environnement (Render, `.env` du VPS ignoré par Git). `SESSION_SECRET` et `ENGINE_TOKEN` générés par Render. Sans `SESSION_SECRET` (32 caractères au moins), la production refuse toute session. |
| 5 | Prix vérifiés côté serveur | OK | Prix du kit, options, livraison et code promo relus en base. Attaque simulée : un prix ou un total glissé dans le formulaire est ignoré. |
| 6 | Paiements revérifiés | Sans objet | Seul le paiement à la livraison existe. Règle pour plus tard : tout prestataire en ligne (CIB, Edahabia…) devra confirmer le paiement par un appel serveur à serveur signé, jamais par la page de retour. |
| 7 | Formulaires contrôlés | OK | Mêmes règles (zod) dans le navigateur et sur le serveur ; longueurs limitées ; champ piège anti-robot. |
| 8 | Zéro faille XSS | OK | Aucun HTML client inséré tel quel ; JSON-LD échappé ; liens admin limités à `https://`. Attaque simulée : du code dans une commande s'affiche comme du texte dans l'admin. |
| 9 | Requêtes paramétrées | OK | Toutes les requêtes passent par Prisma ; une seule requête brute (`SELECT 1`, sans donnée). Attaque simulée : injections dans le suivi et l'activation sans effet. |
| 10 | Fichiers : type et taille | OK | Vrai format lu dans les octets (JPEG, PNG, WebP), poids limité (photos clients, images admin 3 Mo, tarifs 2 Mo). |
| 11 | Lien qui expire | Corrigé | La page de confirmation d'une commande ne s'ouvre plus que 72 heures (ensuite : page « Suivre ma commande », numéro + téléphone). Session admin : 12 h. Code client : 30 jours, jeton signé. |
| 12 | Vraie connexion | Corrigé | Connexion admin : le compteur d'essais était lu avant d'être mis à jour, donc des essais envoyés en même temps pouvaient dépasser la limite de 5 par appareil. L'essai est maintenant compté avant la vérification du mot de passe. |
| 13 | Mots de passe hachés | OK | Comptes admin : scrypt salé, comparaison en temps constant. Mot de passe du propriétaire : jamais stocké, seulement dans l'environnement. |
| 14 | Routes admin fermées | OK | Chaque page, action et export de l'admin vérifie la connexion et le rôle (employé limité). Attaque simulée : rien sans connexion, cookie inventé refusé. |
| 15 | Cookies sécurisés | OK | `HttpOnly`, `Secure` en production, `SameSite=Strict` (admin) / `Lax` (code client), signés (HMAC). |
| 16 | Protection CSRF | Corrigé | Les actions de formulaire étaient déjà protégées par Next.js. Les routes `/api` du studio (photo, cadrage, choix, avancement) refusent maintenant un appel venu d'un autre site. |
| 17 | Tout en HTTPS | OK | Render et Caddy redirigent vers HTTPS ; HSTS 2 ans. Non vérifiable depuis l'environnement de test (pas d'accès au site en ligne). |
| 18 | En-têtes de sécurité | OK | CSP, HSTS, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` ; signature `X-Powered-By` retirée. |
| 19 | CORS limité | OK | Aucun en-tête CORS envoyé : un autre site ne peut pas lire les réponses. Le moteur n'est joignable que de l'intérieur (127.0.0.1 sur Render, réseau Docker sur le VPS) et exige `ENGINE_TOKEN`. |
| 20 | Requêtes plafonnées | Corrigé | Déjà : connexion admin, codes, commandes, suivi, codes promo, relances. Ajouté : cadrage automatique des photos, 30 par code et par quart d'heure (il ne consommait pas d'essai et pouvait saturer le moteur). |
| 21 | Mode debug coupé | OK | `NODE_ENV=production`, pages d'erreur sans détail, documentation FastAPI désactivée, page « design » fermée par défaut. |
| 22 | Dépendances à jour | Corrigé | Next.js 16.5.0, React 19.3.1, next-intl 4.16.3. Faille critique `cross-spawn` corrigée. Restent 3 alertes hautes et 7 moyennes dans des outils (Prisma CLI → `effect`, exceljs → `glob`, `uuid`) : non exploitables ici, le correctif proposé casse ces outils. Python : 0 faille connue ; versions minimales relevées (Pillow, python-multipart, requests). |
| 23 | Paquets inutiles retirés | OK | 10 dépendances, toutes utilisées ; outils de test retirés de l'image de production. |
| 24 | Fichiers exposés retirés | OK | Attaque simulée : `.env`, `.git`, `package.json`, `schema.prisma`, code source… introuvables. `robots.txt` exclut admin, API et pages personnelles. |
| 25 | Journal des activités | Corrigé | Journal de l'admin : connexions, échecs, prix, commandes, comptes, réglages. Ajouté : les compteurs anti-abus techniques (empreintes d'appareil, jamais d'adresse IP) sont effacés après 30 jours. |
| 26 | Attaque simulée | Corrigé | `apps/web/tests/e2e/securite.spec.ts` : 10 attaques rejouées à chaque passage des tests (fichiers sensibles, admin sans connexion, cookie inventé, force brute, rafale, CSRF, injection SQL, prix trafiqué, XSS, lien expiré). Toutes bloquées. |
| 27 | Rapport des failles | Corrigé | Ce document. |

## À faire par le propriétaire

1. **Clé montrée par erreur** : si une clé ou un mot de passe a été partagé hors du serveur, le changer :
   - mot de passe admin : Render → service `deekra` → Environment → `ADMIN_PASSWORD` (toutes les sessions sont alors fermées) ;
   - mot secret Google Sheets : Admin → Google Sheets → « Nouveau mot secret », puis recopier le script ;
   - Gemini et Meta (publication sur les réseaux) : créer une nouvelle clé chez Google / Meta, puis GitHub → Settings → Secrets → `GEMINI_API_KEY` / `META_PAGE_TOKEN` ;
   - base de données : changer le mot de passe chez l'hébergeur, puis `DATABASE_URL` sur Render.
2. **Vérification en ligne** (2 minutes) : ouvrir https://securityheaders.com et saisir l'adresse du site ; la note attendue est A.

Aucune réécriture de l'historique Git n'est nécessaire.

## Failles résiduelles connues

- Alertes npm des outils Prisma CLI et exceljs (voir point 22) : à revoir à chaque mise à jour de ces paquets.
- CSP avec `'unsafe-inline'` pour les scripts : nécessaire au fonctionnement de Next.js sans nonce ; atténué par la liste fermée des domaines autorisés.
