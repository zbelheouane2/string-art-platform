# Recevoir les commandes dans une Google Sheet

Chaque commande validée sur le site est enregistrée en base **et** ajoutée comme
une ligne dans votre Google Sheet. Aucun compte développeur Google n'est nécessaire.

## Mise en place (depuis l'admin, 10 minutes, une seule fois)

Tout se fait dans **Admin → Réglages → Google Sheets** : la page affiche le
script à copier (avec le mot secret déjà inclus), les étapes, le bouton
« Tester la liaison » et l'état des envois.

1. Créez une Google Sheet (par exemple « Commandes DeeKra »).
2. Menu **Extensions → Apps Script**. Effacez le contenu et collez le script copié depuis l'admin.
3. Enregistrez le script.
4. **Déployer → Nouveau déploiement → Application Web**.
   Exécuter en tant que : *Moi*. Qui a accès : *Tout le monde* (pas « avec un compte Google »).
   Autorisez l'accès demandé (Paramètres avancés → Accéder au projet → Autoriser).
5. Ouvrez l'URL de l'application Web (`https://script.google.com/macros/s/…/exec`) dans une fenêtre
   privée : elle doit afficher « Le script DeeKra fonctionne » (sinon l'accès n'est pas « Tout le monde »).
6. Collez cette URL dans l'admin, cochez « Envoyer chaque nouvelle commande », enregistrez, puis « Tester la liaison ».

Chaque « Nouveau déploiement » crée une **nouvelle adresse**. Pour mettre le script à jour en gardant
l'adresse : Gérer les déploiements → crayon → Version : Nouvelle version → Déployer.

### Diagnostic du test

Google répond à un POST par une redirection 302 vers `script.googleusercontent.com`, suivie en GET.
Le site suit lui-même ces redirections (`postToSheet`) et, si la réponse n'est pas du JSON, lit la page
reçue (`src/lib/notify/sheetDiagnosis.ts`) pour afficher la vraie cause : page de connexion Google
(accès mal réglé), autorisation pas accordée, adresse inconnue, erreur du script, mot secret différent,
script non rattaché à la feuille, ou pas de réponse. L'adresse collée est aussi vérifiée à l'enregistrement
(refus des adresses `/dev`, de la feuille ou de l'éditeur, avec explication).

Le script (version 4, `src/lib/notify/sheetScript.ts`) reçoit trois messages, tous protégés par le mot secret :
`order` (nouvelle ligne), `status` (met à jour la colonne « Statut » si l'option est cochée) et `test`
(vérifie la liaison sans rien écrire). Colonnes : Commande, Date, Nom, Téléphone, Wilaya, Commune, Livraison,
Paiement, Quantité, Options, Code promo, Remise, Frais de livraison, Total, Devise, Remarque, Langue, Cadeau,
Acheteur, Tél. acheteur, E-mail acheteur, Message cadeau, Statut. Une ancienne feuille (script version 1) doit
recevoir les colonnes « Code promo » et « Remise » après « Options », puis le nouveau script.
La version 3 écrit comme du texte tout ce qui commence par = + - @ (un client ne peut pas glisser une formule) ;
le site neutralise déjà ces textes avant l'envoi, la mise à jour du script ajoute une seconde protection.
La version 4 répond toujours en JSON (même en cas d'erreur, avec la cause), répond à une simple visite
(`doGet`, sans rien révéler), et pose un verrou pour que deux commandes simultanées ne se mélangent pas.

Si l'envoi échoue (Google indisponible), la commande reste enregistrée en base, l'échec est noté dans le
journal (`order.created`, `sheet: "failed"`) et le bouton « Envoyer les commandes manquantes » la renverra.

## Ancien réglage par variables

Sans réglage dans l'admin, le site utilise encore :

```
ORDER_SHEET_URL=https://script.google.com/macros/s/…/exec
ORDER_SHEET_SECRET=le-même-mot-secret
```
