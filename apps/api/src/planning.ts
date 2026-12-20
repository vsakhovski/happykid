import {sample,type PlanRequest,type PlanResponse} from '@happykid/shared/planning';
import {eventDraft} from '@happykid/shared/criteria';
import type {PlaceResolution} from '@happykid/shared/geography';

const normalize=(s:string)=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9€]+/g,' ').trim();
export async function interpret(q:PlanRequest,lookup:()=>Promise<PlaceResolution>):Promise<PlanResponse>{
 const c=q.criteria,p:PlanResponse['patch']={},key=normalize(q.message);
 const r:PlanResponse={revision:q.revision,patch:p,reply:'',searchRequested:false,outcome:'updated'};
 const clarify=(reply:string):PlanResponse=>({...r,patch:{},reply,outcome:'clarification'});
 const food={...c.food};
 let intent=q.hasCurrentResults||!!(q.pendingQuestion?.kind==='essentials'&&q.pendingQuestion.resumeSearch);
 switch(key){
 case normalize(sample):
 case normalize(sample.replace('7–10','between 7 and 10')):
   Object.assign(p,{occasion:'birthday',childCount:6,childAges:{min:7,max:10},
    food:{...food,...(!food.outsideMeals&&!food.outsideSnacks?{bringOwnFood:food.bringOwnFood??'preferred'}:{}),outsideCake:food.outsideCake??'preferred'}});
   r.reply='I’ve counted six children including your daughter.';intent=true;break;
 case 'bonn 18 april 2027':case 'bonn april 18 2027':{
   const resolved=await lookup();
   if(resolved.status!=='resolved')return clarify('Choose an area to continue.');
   const place=r.place=resolved.places[0];
   p.location={placeId:place.placeId,kind:place.kind};p.locationPreference=place.kind==='city'?null:'preferred';p.date='2027-04-18';
   r.reply='Bonn and surroundings · Sunday 18 April 2027.';break;
 }
 case 'find activities':intent=true;break;
 case 'she loves painting':case 'painting is especially important':{
   const prev=c.interests.find(i=>i.value==='painting');
   const strength=key.startsWith('painting')?'important':prev?.strength??'preferred';
   p.interests=[...c.interests.filter(i=>i.value!=='painting'),{value:'painting',strength}];
   r.reply='I’ve included her interest in painting.';break;
 }
 case 'we must bring our own meals':delete food.bringOwnFood;p.food={...food,outsideMeals:'required'};r.reply='Outside meals are a must.';break;
 case 'cake is enough':delete food.bringOwnFood;delete food.outsideMeals;p.food={...food,outsideCake:food.outsideCake??'preferred'};r.reply='I’ve kept cake and removed the meal request.';break;
 case 'there will be four adults':p.adultCount=4;r.reply='I’ve counted four adults.';break;
 case 'actually eight children':p.childCount=8;r.reply='Eight children in total.';break;
 case 'around €250':case 'maximum €250':{
   const basis=q.pendingQuestion?.kind==='groupBudget'?'total':c.budget?.basis;
   if(!basis||basis==='flexible')return clarify('Choose total, per child or per participant in Budget.');
   p.budget={basis,amountMinor:25000,strength:key.startsWith('around')?'preferred':'required'};
   r.reply='I’ve updated your budget.';break;
 }
 case 'remove the budget':p.budget=null;r.reply='Budget removed.';break;
 default:return {...r,outcome:'unsupported',reply:'This demo supports recorded examples only. You can edit your preferences below.'};
 }
 const draft=eventDraft.safeParse({...c,...p});
 if(!draft.success)return clarify('Check the child count and ages together in Preferences.');
 const missing=(['occasion','location','date'] as const).filter(k=>!draft.data[k]);
 if(missing.length){
   r.outcome='clarification';r.pendingQuestion={kind:'essentials',missing,resumeSearch:intent};
   r.reply=(r.reply+' '+(missing.join()==='location,date'?'Where and when would you like to celebrate?':
     'Please choose '+missing.map(x=>x==='location'?'area':x).join(' and ')+'.')).trim();
 }else r.searchRequested=intent&&(key==='find activities'||JSON.stringify(c)!==JSON.stringify(draft.data));
 return r;
}
