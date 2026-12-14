# Espace admin

Adresse : `/admin` (en français, hors moteurs de recherche).

## Connexion et comptes

- **Propriétaire** : identifiant `admin` (ou vide) et le mot de passe `ADMIN_PASSWORD` du serveur. Toujours administrateur, ne peut pas être supprimé depuis l'admin.
- **Comptes nominatifs** (Réglages → Comptes) : identifiant, mot de passe (10 caractères au moins, stocké en empreinte scrypt), rôle.
- Session : cookie signé (`SESSION_SECRET`), 12 h. Un compte désactivé, changé de rôle ou de mot de passe perd ses sessions ouvertes.
- 5 essais ratés par quart d'heure et par appareil.

## Rôles (`src/lib/admin/permissions.ts`)

| Rubrique | Administrateur | Employé |
|---|---|---|
| Tableau de bord | complet | sans chiffre d'affaires |
| Commandes (voir, confirmer, changer l'état) | ✓ | ✓ |
| Stock et ruptures | ✓ | ✓ |
| Avis clients | ✓ | ✓ |
| Annonce, FAQ | ✓ | ✓ |
| Export Excel des commandes, clients, statistiques | ✓ | — |
| Prix, codes promo, livraison, codes d'activation | ✓ | — |
| Textes, photos, contacts, référencement | ✓ | — |
| Comptes, Google Sheets, journal | ✓ | — |

## Où sont les données

| Réglage | Stockage |
|---|---|
| Annonce, contacts, Google Sheets, photos remplacées, référencement, FAQ ajoutée | table `Setting` (JSON par clé, `src/lib/settings.ts`, repli sur les valeurs par défaut si la base ne répond pas) |
| Textes modifiés | table `ContentOverride` (langue + clé), appliqués par-dessus `messages/<langue>.json` |
| Images téléversées | table `MediaAsset`, servies par `/media/<id>` (cache 1 an) |
| Exemples avant/après | table `ShowcaseExample` |
| Avis | table `CustomerReview` |
| Stock | `Product.stockQuantity`, `Product.soldOut` |

Toutes les opérations sont notées dans `AuditLog` (acteur `admin` ou `admin:<identifiant>`), visibles dans Réglages → Journal.

## Effacer les données d'un client (loi 18-07)

Quand un client demande la suppression de ses informations, le **propriétaire** (connexion `admin`, pas les comptes nominatifs) ouvre « Effacer les données… » sous le client, dans **Clients** ou dans **Commandes**, et tape `EFFACER` pour confirmer (`src/lib/admin/erasure.ts`).

- Les commandes ne sont pas supprimées, elles sont **anonymisées** : nom, téléphones (client et destinataire), e-mail, commune, note, message cadeau et numéro de colis effacés ; numéro de commande, articles, montants, état et wilaya gardés (comptabilité, statistiques).
- Toutes les commandes du même numéro de téléphone sont traitées d'un coup. Les commandes non terminées (`CheckoutLead`) du même numéro et les avis laissés sur ces commandes sont supprimés.
- Refusé tant qu'une de ces commandes est en attente, confirmée ou expédiée : l'annuler, ou attendre qu'elle soit livrée.
- Le client effacé disparaît de la page Clients ; ses commandes affichent « Données effacées à la demande du client ».
- Journal : « Données d'un client effacées », avec les seuls numéros de commande.
- **À faire à la main** : supprimer la ou les lignes dans la Google Sheet, et dans les fichiers Excel déjà téléchargés. Le message de confirmation le rappelle.
- Les photos des portraits ne sont pas liées aux commandes : elles sont déjà effacées automatiquement après le calcul (`photoDeleteAfter`).

## Commandes non terminées (`/admin/relances`)

Dès qu'un client tape un numéro de mobile valide sur la page de commande, sa saisie (nom, téléphone, wilaya, commune, panier, langue) est gardée dans `CheckoutLead`, même s'il ne valide pas. Pour un cadeau, c'est l'acheteur qui est gardé.

- La fiche apparaît dans l'admin 20 minutes après la dernière saisie (`commerce.leads.quietMinutes`).
- « Écrire sur WhatsApp » ouvre wa.me avec un message de relance dans la langue du client (`src/lib/leads.ts`), puis « C'est fait » la range dans « Déjà relancés ». « Retirer » l'écarte.
- Si le client valide ensuite sa commande (même onglet ou même numéro), la fiche passe dans « Devenus commandes » avec le numéro de commande.
- Effacement automatique après 30 jours (`commerce.leads.retentionDays`), par le ménage lancé depuis `/api/health` (vérification Docker toutes les 30 minutes sur le VPS).
- Anti-spam : champ piège, 10 nouvelles fiches par appareil et par heure au plus.
- Accès : administrateur et employé (comme les commandes). Mention ajoutée à la page « Données personnelles » et sous le bouton de commande.

## Suivi des colis

- Livraison → société → « Page de suivi des colis » : adresse https de la page de suivi du transporteur, avec `{code}` à la place du numéro de colis.
- Commandes : un champ « N° de colis » sur les commandes confirmées et expédiées. Une commande expédiée affiche « Envoyer le suivi sur WhatsApp » (wa.me, gratuit) : numéro de commande, société, numéro de colis et lien de suivi, dans la langue du client (`src/lib/admin/trackingMessage.ts`). Pour un cadeau, le message va à l'acheteur.
- La recherche des commandes trouve aussi un numéro de colis.

## Badge promo du site (`/admin/promos`)

Un code coché « Afficher sur le site » est annoncé par un badge jaune en bas de page (à gauche ; à droite en arabe), tant qu'il est actif, dans ses dates et sous son plafond d'utilisations. Un seul badge à la fois : le code annoncé le plus récent l'emporte (colonne « Sur le site » : « Affiché » ou « En attente »).

- Le badge montre la remise (« -10 % », « 10% OFF », « خصم 10% »), et un compte à rebours les 7 derniers jours si le code a une date de fin.
- Un clic ouvre le détail : code à copier, minimum d'achat, bouton « J'en profite » qui ouvre la commande avec le code déjà appliqué (`/commander?promo=CODE`, revérifié par le serveur).
- La croix le masque pour ce visiteur (mémorisé dans son navigateur) ; un nouveau code réapparaît.
- Il se place au-dessus de la barre d'achat et du bandeau de consentement, et n'apparaît pas dans le guide de montage, l'activation et la confirmation de commande.
- Jamais affichés au client : la note interne et les compteurs d'utilisation.

## Fiche commande (`/admin/commandes/<numéro>`)

Un clic sur le numéro d'une commande ouvre sa fiche (administrateur et employé) :

- **État et actions** : les mêmes boutons que la liste (confirmer sur WhatsApp, n° de colis, suivi, changement d'état), qui reviennent sur la fiche.
- **Client et livraison**, **articles** et détail du total.
- **Notes internes** (`OrderNote`) : jamais montrées au client, ni copiées dans le journal. Chacun retire les siennes ; l'administrateur peut retirer toutes celles de la commande.
- **Modifier la commande** (à confirmer ou confirmée seulement) : nom et téléphone du destinataire, wilaya, commune, note du client, **frais de livraison** (vide = à confirmer). Les **quantités** ne se changent qu'avant confirmation (le stock est retiré à la confirmation ; 0 retire une option, le kit reste à 1 au moins). Le total et le montant du paiement sont recalculés ; la remise déjà accordée est gardée sans dépasser les articles (`src/lib/admin/orderEdit.ts`). Le journal note les champs modifiés, jamais les nouvelles valeurs personnelles. La ligne de la Google Sheet n'est pas corrigée : le message de confirmation le rappelle.
- **Historique** : création, modifications, changements d'état, colis, notes, liste noire, avec la date et qui l'a fait (lu dans `AuditLog`).
- **Autres commandes du même numéro** (client ou destinataire).

## Score de risque (paiement à la livraison)

Chaque commande reçoit une pastille **Risque faible / moyen / élevé** dans la liste et sur la fiche, avec ses raisons (`src/lib/admin/risk.ts`, calcul pur et testé). Le score n'empêche jamais une commande : il aide à confirmer d'abord les commandes sûres.

| Signal | Points |
|---|---|
| Numéro sur liste noire | élevé d'office |
| Colis déjà retourné avec ce numéro | +40 chacun (3 au plus) |
| Commande déjà annulée | +15 chacune (3 au plus) |
| Autre commande en cours avec ce numéro (3 jours) | +25 |
| Nom avec chiffres, trop court, lettre répétée, nom de test | +25 |
| Prénom ou nom seul | +10 |
| Numéro peu crédible (même chiffre répété, suite) | +30 |
| 3 kits ou plus | +15 |
| Commande déjà livrée | −25 chacune (2 au plus) |

Moyen à partir de 20 points, élevé à partir de 50. Les numéros comparés sont ceux de l'acheteur et du destinataire.

**Liste noire** (`BlockedPhone`) : depuis la fiche, « Mettre ce numéro sur liste noire » (raison facultative), puis « Retirer de la liste noire ». Toutes les commandes du numéro passent en rouge. L'effacement des données d'un client (loi 18-07) retire aussi ses notes internes et son numéro de la liste noire.

## Notifications et admin installable (`/admin/notifications`)

- **Application sur l'écran d'accueil** : l'admin a un manifeste (`/admin/manifest.webmanifest`) et un service worker (`/admin/sw.js`, portée `/admin`, sans cache des pages). Android : Chrome → Installer l'application. iPhone : Safari → Partager → Sur l'écran d'accueil (iOS 16.4 ou plus pour les notifications).
- **Notifications du téléphone** (Web Push) : bouton « Activer les notifications sur cet appareil » (administrateur et employé), liste des appareils, retrait et notification d'essai. Les clés VAPID sont créées au premier passage et gardées dans le réglage `notifications` ; seule la clé publique est envoyée au navigateur. Un appareil désinstallé est retiré automatiquement.
- **Telegram** (administrateur) : jeton du bot (@BotFather) et identifiant de la discussion (@userinfobot ; un groupe commence par -), avec un message d'essai. Le jeton n'est jamais réaffiché en entier.
- **Contenu** : « Nouvelle commande DK-… », montant, wilaya, articles et niveau de risque, avec le lien vers la fiche. Jamais le nom ni le téléphone du client. Envoyé après la réponse au client (`after`), sans jamais bloquer ni faire échouer la commande (`src/lib/notify/adminAlerts.ts`, `newOrder.ts`).
- Cases « Chaque nouvelle commande » et « Les alertes automatiques » pour choisir quoi recevoir.

## Commande saisie à la main (`/admin/commandes/nouvelle`)

Bouton « Nouvelle commande » dans Commandes (administrateur et employé), pour une commande reçue par WhatsApp, Instagram, Facebook, TikTok, téléphone ou en direct (`Order.source`, « site » pour le site).

- Mêmes prix, options et grille de livraison que le site (`checkoutOptions`), paiement à la livraison. Frais : la grille, sinon le montant saisi, sinon « à confirmer ».
- « Déjà confirmée avec le client » (cochée par défaut) : la commande passe tout de suite à Confirmée et le stock est retiré.
- Ligne envoyée dans la Google Sheet (la note commence par l'origine, ex. « [Instagram] »), journal « Nouvelle commande » avec l'auteur et l'origine. Pas de notification (c'est l'équipe qui l'a saisie).
- L'origine apparaît dans la liste et dans Statistiques → Origine des commandes.

## Actions groupées, bons de préparation, pages

- Liste des commandes par **pages de 50** (« Plus récentes / Plus anciennes »), filtres et recherche gardés.
- Cases à cocher : **« Passer à… »** change l'état de toutes les commandes cochées (100 au plus), avec les mêmes effets qu'à l'unité (stock, colonne Statut de la Google Sheet, journal ; `src/lib/admin/orderStatus.ts`).
- **« Imprimer les bons de préparation »** ouvre `/admin/commandes/imprimer` : un bon par page (destinataire, téléphone, adresse, livraison, articles à cocher, montant à encaisser).

## Statistiques enrichies

- **Confirmation et retours par wilaya** (20 wilayas les plus commandeuses ; retours en rouge à partir de 20 %).
- **Origine des commandes** (site, Instagram, WhatsApp…), avec les montants.
- **Ventes récupérées par les relances** : commandes non terminées relancées puis passées.
- **Marge estimée** : ventes hors livraison moins le coût des articles, saisi en bas de la page (« Coût des articles », réglage `costs`, jamais affiché sur le site). Rien n'est calculé tant qu'un article vendu n'a pas de coût.

## Alertes automatiques

Vérifiées toutes les 30 minutes (lancées par `/api/health`, `src/lib/admin/alerts.ts` et `alertsData.ts`), affichées en haut du tableau de bord et envoyées sur les téléphones et Telegram (case « Les alertes automatiques » de la page Notifications). Seuils dans `commerce.alerts` (`src/config/commerce.ts`) :

- stock bas (5 articles ou moins) ou rupture ;
- code promo presque épuisé (80 % de son plafond) ou épuisé ;
- chute des commandes du site (en 24 h, 30 % ou moins de la moyenne des 14 jours précédents, pour une boutique à 2 commandes par jour au moins) ;
- commandes jamais arrivées dans la Google Sheet ;
- commandes à confirmer depuis plus de 24 h.

Une même alerte n'est renvoyée qu'après 24 h (réglage `alertState`). L'employé ne voit que les alertes de stock et de commandes.

## Portraits des clients (`/admin/portraits`)

- Dans la fiche commande, **« Relier le code »** : le code d'activation glissé dans le colis (vérifié, refusé s'il est déjà relié à une autre commande). L'étape du client s'affiche : code pas encore utilisé, activé, portrait choisi, tissage en cours (en %), terminé.
- **« Demander un avis sur WhatsApp »** dès que la commande est livrée ou le portrait terminé, tant que le client n'a pas laissé d'avis : message dans sa langue avec le lien de la page Suivre ma commande (où l'avis se dépose).
- La page Portraits des clients montre les codes activés sur 90 jours, par étape, et signale « Avis à demander ».

## Double vérification du propriétaire (`/admin/securite`)

Réservée à la connexion « admin » (`src/lib/admin/totp.ts`, TOTP RFC 6238, sans dépendance).

1. « Activer la double vérification » : scanner le QR code avec Google Authenticator, Microsoft Authenticator ou 2FAS, puis taper le code à 6 chiffres.
2. 8 **codes de secours** à usage unique sont affichés une seule fois (gardés en empreinte SHA-256).
3. Ensuite, la page de connexion demande le « Code de vérification » : le code de l'application, ou un code de secours. Un code faux compte comme un essai raté (5 par quart d'heure).
4. Désactiver ou recréer les codes de secours demande un code de l'application.

Si la base ne répond pas, la connexion du propriétaire échoue au lieu de sauter la vérification. **Téléphone et codes de secours perdus** : supprimer la ligne `ownerTotp` de la table `Setting` sur le serveur.

## Comptes à brancher plus tard

Ces trois services attendent l'ouverture d'un compte par le propriétaire. Tout se règle dans l'admin, sans toucher au code ni aux variables d'environnement. Les clés sont gardées dans la table `Setting`, jamais réaffichées (un champ laissé vide garde la valeur enregistrée), jamais écrites dans le journal, et peuvent être effacées d'un clic.

### Sociétés de livraison : création des colis par API (`/admin/livraison/<société>`, carte « Compte API »)
- Yalidine : « API ID » et « API Token » de l'espace développeur Yalidine. ZR Express : identifiant du compte (« Tenant ») et clé API.
- Choisir la **wilaya de départ** des colis, cocher « Créer les colis par l'API », puis « Tester la connexion ».
- Fiche d'une commande confirmée sans numéro de colis : bouton **« Créer le colis chez … »** ; liste des commandes : **« Créer les colis (commandes confirmées) »** sur les commandes cochées (50 au plus). Le numéro de colis est enregistré tout seul.
- Montant à encaisser : le total si le client paie à la livraison, sinon 0. ZR Express plafonne à 150 000 DA par colis.
- **Retrait au bureau** : à créer à la main chez la société pour l'instant (il faut choisir le bureau), puis saisir le numéro.
- **Suivi automatique** : toutes les `commerce.parcelSyncEveryMinutes` minutes (60), le ménage périodique lit l'état des colis en cours. « Livré » passe la commande à Livrée, « Retour » à Retournée, un colis en route passe une commande confirmée à Expédiée. On n'avance que dans ce sens (une commande annulée ou livrée ne bouge plus). Le journal note l'auteur « Transporteur (code) ».
- Code : `src/lib/shipping/` (`yalidine.ts`, `zrexpress.ts`, `http.ts`, registre `index.ts`), `src/lib/admin/parcelBuild.ts` (fonctions pures), `src/lib/admin/parcels.ts`, actions `src/app/admin/_actions/shipping.ts`.
- ⚠️ **ZR Express** : la documentation de la nouvelle plateforme (api.zrexpress.app) n'était pas lisible sans compte. Les en-têtes (`X-Tenant`, `X-Api-Key`) sont connus, mais les chemins (`ZR_PATHS`) et les noms de champs (`zrParcelBody`) sont à vérifier à l'ouverture du compte : ils sont regroupés en haut de `zrexpress.ts`. Yalidine suit sa documentation API v1 (`X-API-ID` / `X-API-TOKEN`, `POST /parcels/`, `GET /parcels/<suivi>`).

### WhatsApp Business (`/admin/whatsapp`)
- API Cloud de Meta : identifiant du numéro (Phone number ID), jeton d'accès permanent (utilisateur système), secret de l'application. Version de l'API : `v23.0` par défaut (réglage `whatsapp.apiVersion`).
- Deux **modèles** à faire approuver chez Meta (catégorie Utilitaire) : confirmation (`{{1}}` prénom, `{{2}}` n° de commande, `{{3}}` total, deux boutons de réponse rapide « Oui » puis « Annuler ») et suivi (`{{1}}` prénom, `{{2}}` n° de commande, `{{3}}` société, `{{4}}` n° de colis). Langue du modèle choisie selon la langue du client.
- **Envoi automatique** (à cocher) : demande de confirmation à chaque commande du site, numéro de colis au passage à « Expédiée » (ou dès que le numéro est saisi sur une commande expédiée). Chaque message n'est envoyé qu'une fois par commande. Boutons d'envoi manuel sur la fiche commande.
- **Webhook** `/api/whatsapp/webhook` : adresse et jeton de vérification affichés sur la page, à coller chez Meta (champ `messages`). Chaque notification est vérifiée (signature `X-Hub-Signature-256`, secret de l'application) ; Meta reçoit sa réponse tout de suite, le traitement suit.
- Réponse **« Oui »** (bouton ou texte : oui, نعم, ok…) à une demande de confirmation d'une commande à confirmer : la commande passe à Confirmée (stock retiré, journal « Client (WhatsApp) »). « Annuler » ou toute autre réponse devient une **note interne** sur la fiche : l'annulation reste décidée par l'équipe.
- Table `WhatsAppMessage` (migration `20261214132527_whatsapp_messages`) : message, état de remise (envoyé, reçu, lu, échec) et réponse ; supprimée avec la commande et à l'effacement des données d'un client.
- Code : `src/lib/notify/whatsappCloud.ts` (fonctions pures), `src/lib/notify/whatsapp.ts`, `src/app/api/whatsapp/webhook/route.ts`, `src/app/admin/_actions/whatsapp.ts`.

### Assistant (`/admin/assistant`, administrateur seulement)
- Clé API Anthropic (console.anthropic.com > API Keys, crédit prépayé) saisie dans la page ; « Tester la clé » ne pose aucune question (rien de facturé).
- Modèle `claude-opus-5-5`, réflexion adaptative, profondeur réglable (`low`, `medium` par défaut, `high`). Le **repli côté serveur** (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`) est activé : si le modèle décline une question, l'API la repasse à un autre modèle dans le même appel.
- Cinq **outils en lecture seule** qui ne renvoient que des chiffres agrégés : résumé des ventes, ventes par jour, stock, commandes par wilaya, codes promo. Aucun nom, téléphone ni adresse de client n'est envoyé. L'assistant ne peut rien modifier.
- API Messages avec une boucle d'outils dans notre serveur (6 tours au plus) plutôt que Managed Agents : les outils lisent notre base, l'échange est court, pas besoin de conteneur hébergé.
- Le journal note chaque question (« Question posée à l'assistant ») sans son contenu.
- Code : `src/lib/admin/assistantCore.ts` (boucle et outils, testés), `src/lib/admin/assistant.ts`, `src/app/admin/_actions/assistant.ts`, `src/app/admin/_ui/AssistantChat.tsx`.
