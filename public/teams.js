// Sample records and uniform palettes are illustrative.
export const teams = {
  BOS:['Boston','Celtics','22–8','#00834d','#ffffff','00'],
  NYK:['New York','Knicks','19–12','#1755af','#ff833e','11'],
  LAL:['Los Angeles','Lakers','18–12','#ffc529','#532482','23'],
  GSW:['Golden State','Warriors','16–14','#164ebe','#ffcf33','30'],
  CHI:['Chicago','Bulls','14–16','#cc1539','#13151e','1'],
  MIA:['Miami','Heat','17–13','#1d1d25','#f04955','13'],
  MIL:['Milwaukee','Bucks','16–15','#00533f','#ede2c2','34'],
  DEN:['Denver','Nuggets','20–10','#1b2c4d','#ffd456','15'],
  PHX:['Phoenix','Suns','15–15','#492585','#ff9146','1'],
  DAL:['Dallas','Mavericks','18–13','#1263ac','#e0edf8','2'],
  MIN:['Minnesota','Timberwolves','19–11','#133553','#81db53','5'],
  OKC:['Oklahoma City','Thunder','24–6','#0c82cb','#ff7737','2'],
  CLE:['Cleveland','Cavaliers','23–8','#880636','#f9bc3b','45'],
  IND:['Indiana','Pacers','14–16','#fbc932','#193465','0'],
  ATL:['Atlanta','Hawks','17–14','#c72b32','#ffce54','11'],
  TOR:['Toronto','Raptors','10–20','#b92040','#212333','4'],
  ORL:['Orlando','Magic','18–13','#145eb8','#bccad5','5'],
  BKN:['Brooklyn','Nets','11–19','#25252a','#ffffff','33'],
  PHI:['Philadelphia','76ers','13–17','#1356c7','#ea3649','21'],
  CHA:['Charlotte','Hornets','9–21','#057c88','#301d76','1'],
  DET:['Detroit','Pistons','16–14','#2058a9','#ef3b59','2'],
  WAS:['Washington','Wizards','6–24','#be1a38','#162f48','8'],
  MEM:['Memphis','Grizzlies','20–11','#80b3dc','#172e52','12'],
  NOP:['New Orleans','Pelicans','9–22','#102e48','#dcac60','1'],
  SAS:['San Antonio','Spurs','16–14','#20232a','#bcc6ce','1'],
  HOU:['Houston','Rockets','20–10','#d0193a','#ffffff','4'],
  UTA:['Utah','Jazz','8–22','#512992','#f8de45','23'],
  POR:['Portland','Trail Blazers','11–19','#17181c','#ed354a','0'],
  SAC:['Sacramento','Kings','14–16','#552885','#dae0eb','5'],
  LAC:['LA','Clippers','17–14','#183479','#e93245','2']
};
export const times=['7:00 PM','7:30 PM','8:00 PM','8:30 PM','9:00 PM','10:00 PM'];
export function slate(day) {
  const codes=Object.keys(teams);
  const start=(day-3)*11;
  return times.map((_,i)=>[0,1].map(j=>codes[(start+((i+j*Math.floor((day-1)/3))%6)*2+j+60)%30]));
}
