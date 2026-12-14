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
