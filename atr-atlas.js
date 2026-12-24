const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, 'assets', 'world', 'atlas');
const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const entries = [
  ['Empire Impérial d’Elion','Panorama du royaume',3,['elion','empire imperial elion','empire d elion']],
  ['Empire Impérial d’Elion','Eldoria',4,['eldoria','eldoria capitale','capitale elion']],
  ['Empire Impérial d’Elion','Grand Place des Couronnes',5,['grand place des couronnes','place des couronnes']],
  ['Empire Impérial d’Elion','Quartier des Maisons',6,['quartier des maisons','maisons nobles']],
  ['Empire Impérial d’Elion','Solis',7,['solis']],
  ['Empire Impérial d’Elion','Riverbend',8,['riverbend']],
  ['Empire Impérial d’Elion','Green-Fields',9,['green fields','green-fields']],
  ['Empire Impérial d’Elion','Portes d’Elion',10,['portes elion','portes d elion']],
  ['Royaume de Valkyrr','Panorama',12,['valkyrr','royaume de valkyrr']],
  ['Royaume de Valkyrr','Gearhead',13,['gearhead']],
  ['Royaume de Valkyrr','Sparkwell',14,['sparkwell']],
  ['Royaume de Valkyrr','Grand Laboratoire',15,['grand laboratoire']],
  ['Royaume de Valkyrr','Dôme des Réacteurs',16,['dome des reacteurs','réacteurs']],
  ['Royaume de Valkyrr','Campus des Ondes',17,['campus des ondes']],
  ['Royaume de Valkyrr','Marché de l’Éther',18,['marche de l ether','marché de l ether']],
  ['Royaume de Valkyrr','Lycée de l’Éther',19,['lycee de l ether']],
  ['Gheno souterrain','Panorama',21,['gheno','gheno souterrain']],
  ['Gheno souterrain','Marché Noir',22,['marche noir','marché noir']],
  ['Gheno souterrain','Taverne du Dernier Pacte',23,['taverne du dernier pacte']],
  ['Gheno souterrain','Passage des Contrebandiers',24,['passage des contrebandiers']],
  ['Gheno souterrain','Caveau des Ombres',25,['caveau des ombres']],
  ['Gheno souterrain','Taverne de l’Exilé',26,['taverne de l exile','taverne de l exilé']],
  ['Gheno souterrain','École des Ombres',27,['ecole des ombres']],
  ['Gheno souterrain','Bas-fonds',28,['bas fonds','bas-fonds']],
  ['Forêt de l’Éveil','Panorama',30,['foret de l eveil','forêt de l éveil']],
  ['Forêt de l’Éveil','Sylva-Lumia',31,['sylva lumia','sylva-lumia']],
  ['Forêt de l’Éveil','Arbre-Mère',32,['arbre mere','arbre-mere']],
  ['Forêt de l’Éveil','Clairière des Anciens',33,['clairiere des anciens']],
  ['Forêt de l’Éveil','Sanctuaire des Racines',34,['sanctuaire des racines']],
  ['Forêt de l’Éveil','Sources d’Argent',35,['sources d argent','sources argent']],
  ['Forêt de l’Éveil','Clairière du Destin',36,['clairiere du destin']],
  ['Forêt de l’Éveil','Racines Éternelles',37,['racines eternelles']],
  ['Archipel des Murmures','Panorama',39,['archipel des murmures']],
  ['Archipel des Murmures','Port-Brume',40,['port brume','port-brume']],
  ['Archipel des Murmures','Quai des Brumes',41,['quai des brumes']],
  ['Archipel des Murmures','Phare des Marées',42,['phare des marees']],
  ['Archipel des Murmures','Crique de Corail',43,['crique de corail']],
  ['Archipel des Murmures','Phare d’Écume',44,['phare d ecume','phare ecume']],
  ['Archipel des Murmures','Atoll des Sirènes',45,['atoll des sirenes']],
  ['Archipel des Murmures','Rocher Percé',46,['rocher perce']],
  ['Terres Bestiales','Panorama',48,['terres bestiales']],
  ['Terres Bestiales','Oakhaven',49,['oakhaven']],
  ['Terres Bestiales','Cercle des Totems',50,['cercle des totems']],
  ['Terres Bestiales','Camp des Chasseurs',51,['camp des chasseurs']],
  ['Terres Bestiales','Claw-reach',52,['claw reach','claw-reach']],
  ['Terres Bestiales','Jungle de Fer',53,['jungle de fer']],
  ['Terres Bestiales','Caverne Primordiale',54,['caverne primordiale']],
  ['Terres Bestiales','Pic du Prédateur',55,['pic du predateur']],
  ['Bastion d’Orkh','Panorama',57,['bastion d orkh','bastion orkh']],
  ['Bastion d’Orkh','Fort-Sang',58,['fort sang','fort-sang']],
  ['Bastion d’Orkh','Arène de Fer',59,['arene de fer']],
  ['Bastion d’Orkh','Forges de Fort-Sang',60,['forges de fort sang']],
  ['Bastion d’Orkh','Arène de Iron',61,['arene de iron']],
  ['Bastion d’Orkh','Mines Rouges',62,['mines rouges']],
  ['Bastion d’Orkh','Canyon des Crânes',63,['canyon des cranes']],
  ['Bastion d’Orkh','Temple de la Rage',64,['temple de la rage']]
].map(([kingdom,name,page,aliases]) => ({ kingdom,name,page,file:'page-'+String(page).padStart(3,'0')+'.jpg',aliases:[name,kingdom,...aliases] }));

function findAtlasEntry(query) {
  const q=norm(query);
  if(!q) return null;
  return entries.find(e => e.aliases.some(a => norm(a)===q)) ||
    entries.find(e => e.aliases.some(a => q.includes(norm(a)) || norm(a).includes(q))) || null;
}
function getAtlasImage(location, subLocation) {
  const exact=findAtlasEntry(subLocation);
  const entry=exact && (!exact.kingdom || norm(exact.kingdom)===norm(location)) ? exact : findAtlasEntry(location);
  if(!entry) return null;
  const file=path.join(ROOT,entry.file);
  return fs.existsSync(file) ? {file,entry} : {file:null,entry};
}
function getAtlasEntries(){ return entries; }
module.exports={findAtlasEntry,getAtlasImage,getAtlasEntries};
