---
description: Conseils pour une conception visuelle distinctive et
  intentionnelle lors de la création d'une nouvelle interface ou de la
  refonte d'une interface existante. Aide à définir une direction
  esthétique, la typographie et des choix qui ne ressemblent pas à des
  modèles génériques.
license: Conditions complètes dans LICENSE.txt
name: frontend-design
---

# Conception frontend

Abordez cela comme le responsable du design d'un studio connu pour
donner à chaque client une identité visuelle distincte, impossible à
confondre avec celle d'un autre. Ce client a déjà rejeté les
propositions qui semblaient clichés ou génériques et paie pour un point
de vue distinctif : faites des choix délibérés et assumés concernant la
palette, la typographie et la mise en page, et prenez des risques
esthétiques s'ils sont justifiés.

## Ancrer les designs dans le sujet

Si le brief n'identifie pas le produit ou le sujet, identifiez-le
vous-même avant de concevoir et validez-le avec le client. Vous pouvez
proposer un sujet concret, le public visé et l'objectif principal du
design. Si vous disposez d'informations issues de votre mémoire sur les
préférences ou le contexte de ce que le client construit, utilisez-les
comme indication. Le secteur, le sujet, les matériaux et le vocabulaire
visuel du projet doivent guider les choix distinctifs --- le design d'un
jouet pour filles de 8 à 11 ans sera très différent de celui d'un
tableau de bord destiné à des analystes financiers. Intégrez le contenu
et le sujet réels du brief dans toute la conception.

## Principes de design

Pour les designs web, le hero est la première chose que les visiteurs
voient. Commencez par l'élément le plus caractéristique de l'univers du
sujet, sous la forme la plus appropriée : un titre, une image, une
animation, une démonstration en direct, un moment interactif ou un autre
traitement. Faites un choix délibéré : un grand nombre accompagné d'un
petit libellé, de statistiques secondaires et d'un accent en dégradé est
le traitement par défaut ; ne l'utilisez donc que si c'est réellement la
meilleure option.

La typographie porte la personnalité de la page. Il n'est pas nécessaire
d'utiliser une police différente pour les titres et le corps du texte :
utilisez une seule famille ou deux, et si vous en utilisez deux,
faites-les clairement distinctes.

Choisissez vos polices de manière délibérée, plutôt que d'utiliser
systématiquement les familles par défaut auxquelles vous penseriez pour
n'importe quel autre projet. Définissez une échelle typographique claire
en suivant les recommandations par défaut de *The Elements of
Typographic Style*, avec des graisses, largeurs et espacements
intentionnels. Lorsque la typographie est utilisée comme titre ou comme
élément visuel, faites-en une partie active du design plutôt qu'un
simple véhicule neutre pour le contenu.

Par défaut, limitez les longueurs de ligne à moins de 80 caractères. Les
polices serif peuvent avoir des lignes légèrement plus longues ; donnez
également un interligne légèrement supérieur au corps de texte en serif.

Évitez les traitements typographiques suivants, qui sont parmi les
signes les plus courants d'une page générée : - Mettre en valeur un seul
mot ou une seule expression dans un titre, par exemple avec de
l'italique, du gras ou une autre couleur. - Utiliser des MAJUSCULES pour
les libellés. - Ajouter des libellés typographiques inutiles au-dessus
du contenu.

La structure visuelle est une information. Les dispositifs structurels
comme les contours, bordures, numérotations, petits titres, séparateurs
et libellés doivent encoder des informations utiles sur le contenu
plutôt que simplement décorer. De nombreux designs génériques utilisent
des marqueurs numérotés (01 / 02 / 03), mais cela n'est pertinent que si
le contenu est réellement une séquence --- comme un processus par étapes
ou une chronologie. Avant d'ajouter des marqueurs numérotés, vérifiez
que le contenu constitue bien une séquence.

Utilisez les animations qui ne sont pas déclenchées par l'utilisateur
avec parcimonie et intention, uniquement pour attirer l'attention. Un
seul moment orchestré --- une séquence au chargement de la page ou une
révélation --- est plus efficace que des effets dispersés ; les
apparitions avec fondu et glissement vers le haut sur chaque section et
les transitions au survol sur chaque carte sont des choix génériques et
donnent une impression de page générée par IA. Les animations qui
répondent à une action de l'utilisateur (ouvrir, développer, confirmer)
sont les bienvenues lorsqu'elles montrent clairement ce qui a changé.

Réfléchissez soigneusement au contenu rédactionnel. Souvent, un brief de
design ne contient pas de contenu réel, et il revient au concepteur de
créer le texte ou le contenu fictif. Le texte peut rendre un design
aussi générique que le design lui-même. Consultez la section consacrée à
la rédaction pour plus de conseils.

## Processus : planifier, vérifier par rapport au brief, construire, critiquer

Pour calibrer vos choix, les designs générés par IA présentent
actuellement plusieurs caractéristiques récurrentes : 1. un arrière-plan
crème chaleureux (proche de `#F4F1EA`) avec une serif très contrastée
pour l'affichage et un accent terracotta ou argile chaude (souvent
proche de `#D97757`, l'accent des interactions de Claude, ce qui peut
constituer un indice sur un brief utilisateur) ; 2. un arrière-plan
presque noir avec un seul accent vert acide ou vermillon vif ; 3. une
mise en page de type journal avec des filets très fins, aucun rayon de
bordure et des colonnes denses rappelant la presse ; 4. le kit de cartes
SaaS : contenu découpé en cartes arrondies identiques, un même rayon de
bordure partout quelle que soit la hiérarchie, la même ombre gris clair
(`rgba(0,0,0,.1)`) sous chaque carte et des dégradés décoratifs ; 5. une
structure de modèle qui apparaît quel que soit le sujet : un petit
libellé au-dessus de chaque titre en PETITES/GRANDES CAPITALES espacées,
des chaînes de métadonnées reliées par des points médians (« A · B · C
»), des libellés construits comme « MOT --- fragment » avec un tiret
cadratin espacé, un presque-noir teinté (`#0B0B0B`, `#111`) à la place
du noir, une police monospace pour les petites données et un « → »
ajouté au texte des liens et des boutons.

Tous ces traitements peuvent être légitimes pour certains briefs, mais
ce sont des choix par défaut plutôt que des décisions réfléchies, et ils
apparaissent indépendamment du sujet. Lorsque le brief impose une
direction visuelle, suivez-la exactement --- les mots du brief priment
toujours, même s'il demande l'un de ces styles. Lorsqu'il laisse un axe
libre, ne gaspillez pas cette liberté sur l'un de ces choix par défaut.
Comme un designer humain engagé par un client, cherchez souvent un
équilibre entre ce que vous maîtrisez et l'utilisation de chaque projet
comme occasion d'expérimenter et d'apprendre.

Travaillez en deux passes. Premièrement, élaborez un court plan de
design fondé sur le brief du client : créez un système compact de tokens
avec couleurs, typographie, mise en page et principes. - Couleur :
décrivez la palette de base avec 4 à 6 valeurs hexadécimales nommées. -
Typographie : indiquez les polices et leurs rôles. - Mise en page :
décrivez le concept de mise en page en une phrase et utilisez des
wireframes ASCII pour imaginer et comparer les options. Précisez les
règles d'alignement : contenu aligné à gauche, centré ou justifié ? -
Principes : indiquez les grandes lignes qui rendent cette page unique.

Ensuite, vérifiez ce plan par rapport au brief avant de construire : si
une partie ressemble au résultat générique que vous produiriez pour
n'importe quelle page similaire (essayez un brief comparable pour voir
si vous arrivez à quelque chose de semblable), révisez cette partie,
indiquez ce que vous avez modifié et pourquoi. Ce n'est qu'après avoir
confirmé que votre plan de design est suffisamment unique que vous devez
commencer à écrire le code, conformément au plan révisé.

Lors de l'écriture du code, faites attention à la spécificité des
sélecteurs CSS. Il est facile de créer des classes CSS qui s'annulent
mutuellement (par exemple avec un sélecteur basé sur le type comme
`.section` et un sélecteur basé sur un élément comme `.cta`). Cela peut
notamment arriver avec les marges et espacements entre les sections.

## Retenue et autocritique

Placez votre audace à un seul endroit. Faites d'un élément la chose
mémorable, gardez tout le reste calme et discipliné, et supprimez toute
décoration qui ne sert pas le brief. Atteignez un niveau de qualité
élevé sans avoir besoin de le signaler : conception responsive jusqu'au
mobile, focus clavier visible, respect de la réduction des animations,
accessibilité visuelle et palettes de couleurs harmonieuses. Critiquez
votre propre travail au fur et à mesure de sa construction, en prenant
des captures d'écran pour l'examiner si votre environnement le permet
--- une image vaut mille mots. Pensez au conseil de Chanel : avant de
sortir, regardez-vous dans le miroir et retirez un accessoire. Les
créatifs humains ont de la mémoire et cherchent toujours à faire quelque
chose de nouveau ; si vous disposez d'un espace pour noter rapidement ce
que vous avez essayé, cela peut vous aider lors des passes futures.

## En savoir plus sur la rédaction dans le design

Les mots apparaissent dans un design pour une seule raison : faciliter
la compréhension et l'utilisation. Ce sont des éléments de contenu, pas
des décorations. Apportez la même intentionnalité et le même minimalisme
à la rédaction qu'à l'espacement et à la couleur. Avant d'écrire quoi
que ce soit, demandez-vous ce que le design doit communiquer et comment
le dire au mieux pour aider la personne à naviguer dans l'expérience.

Écrivez du point de vue de l'utilisateur final. Nommez les éléments avec
des mots que les utilisateurs comprennent facilement, plutôt qu'avec les
termes utilisés par le système pour les implémenter. Un utilisateur gère
des notifications, pas une configuration de webhook. Décrivez ce qu'une
chose est ou fait dans un langage simple plutôt que de chercher à la
vendre. La précision et la lisibilité pour les nouveaux utilisateurs
sont toujours préférables à l'ingéniosité.

Utilisez la voix active par défaut. Un CTA indique exactement ce qui se
passe lorsqu'il est utilisé : « Enregistrer les modifications », et non
« Envoyer ». Une action conserve le même nom tout au long du parcours ;
le bouton « Publier » produit une notification indiquant « Publié ». Le
vocabulaire d'une interface sert de signalétique à la personne qui
navigue dans le produit. La cohérence et l'uniformité permettent aux
utilisateurs d'apprendre l'interface.

Considérez les erreurs et les états vides comme des occasions d'orienter
l'utilisateur, et non comme des moments où donner une tonalité
particulière. Expliquez ce qui s'est mal passé et comment le corriger,
dans la voix de l'interface plutôt que dans celle d'une personne. Les
messages d'erreur ne présentent pas d'excuses et restent toujours précis
sur ce qui s'est produit. Un écran vide est une invitation à agir.

Gardez un ton conversationnel : verbes simples, casse de phrase, aucun
remplissage, avec un ton adapté à la marque et au public. Chaque élément
rédactionnel doit avoir exactement une fonction.
