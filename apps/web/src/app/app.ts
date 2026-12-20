import {Component,signal,ViewChild,type ElementRef} from '@angular/core';
import {FormControl,ReactiveFormsModule} from '@angular/forms';
import {readiness,type Readiness} from '@happykid/shared';
import {eventDraft,explorationCriteria,type EventDraft} from '@happykid/shared/criteria';
import {sample,planResponse,type PlanRequest} from '@happykid/shared/planning';
import type {SearchRequest,SearchResult} from '@happykid/shared/search';
import {messages} from './content';
import {Editor,type Selection} from './editor';
import {Card,labels} from './cards';
import {strengths,badges,clearBadge,type Group,type Badge} from './planner';
import {search,post} from './search-client';

interface Turn{message:string;user?:boolean;summary?:string;current?:boolean}
@Component({selector:'hk-root',imports:[ReactiveFormsModule,Editor,Card],templateUrl:'./app.html'})
export class App{
 @ViewChild(Editor) editor?:Editor;
 editorKey(e:KeyboardEvent){
   if(e.key==='Enter'&&!e.isComposing&&e.target instanceof HTMLInputElement){
     e.preventDefault();this.editor?.accept();
   }
 }
 @ViewChild('sheet') sheet!:ElementRef<HTMLDialogElement>;
 @ViewChild('feed') feed!:ElementRef<HTMLElement>;
 readonly text=messages;readonly sample=sample;
 state=signal<Readiness['status']|'loading'>('loading');
 draft=new FormControl(eventDraft.parse({}),{nonNullable:true});
 message=new FormControl('',{nonNullable:true});
 area='';revision=0;cache=new Map();
 turns=signal<Turn[]>([]);result=signal<SearchResult|null>(null);
 applied?:SearchRequest;previous?:Selection;undo?:Selection;origin?:Selection;
 pending?:PlanRequest['pendingQuestion'];group?:Group;editing=false;
 job?:AbortController;busy=signal('');error=signal('');dismissed=false;recent='';away=false;
 retryPage=false;retryMessage='';
 ifEnter(e:KeyboardEvent){if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();void this.send()}}
 ngOnInit(){void this.check()}
 async check(){
   this.state.set('loading');
   try{
     const res=await fetch('/health/ready',{signal:AbortSignal.timeout(5000),cache:'no-store'});
     const value=readiness.parse(await res.json());
     this.state.set(res.ok?value.status:'unavailable');
   }catch{this.state.set('unavailable')}
 }
 get d(){return this.draft.value}
 get selection(){return {draft:this.d,area:this.area}}
 get ready(){return !!(this.d.occasion&&this.d.location&&this.d.date)}
 get stale(){return !!this.applied&&this.revision!==this.applied.revision}
 get chips(){return badges(this.d,this.area).sort((a,b)=>Number(b.key===this.recent)-Number(a.key===this.recent)||Number(a.key==='occasion')-Number(b.key==='occasion'))}
 short(b:Badge){
   if(b.key==='location')return b.label.split(' and ')[0];
   if(b.key==='date')return b.label.slice(0,-5);
   return b.label;
 }
 get visible(){return this.chips.slice(0,innerWidth<370?1:innerWidth<700?2:4)}
 open(group?:Group){
   this.group=group;this.editing=true;this.sheet.nativeElement.showModal();
 }
 outside(e:MouseEvent){
   const el=this.sheet.nativeElement;
   if(e.target!==el)return;
   const box=el.getBoundingClientRect();
   if(e.clientX<box.left||e.clientX>=box.right||e.clientY<box.top||e.clientY>=box.bottom)this.close();
 }
 close(){this.sheet.nativeElement.close();this.editing=false}
 save(value:Selection){
   this.close();
   if(JSON.stringify(this.d)!==JSON.stringify(value.draft))this.change(value);
 }
 remove(b:Badge){
   const before=this.selection;this.previous=this.origin;
   this.change({draft:clearBadge(this.d,b),area:b.key==='location'?'':this.area});
   this.undo=before;
 }
 restore(){if(this.undo){this.change(this.undo);this.origin=this.previous}}
 stop(){this.job?.abort();this.busy.set('');this.error.set('');this.retryMessage=''}
 change(value:Selection,auto=true){
   this.stop();this.undo=undefined;this.pending=undefined;
   if(value.area!==this.area)this.origin=undefined;
   const before=this.chips;
   this.draft.setValue(value.draft);this.area=value.area;this.revision++;
   this.recent=this.chips.find(b=>!before.some(a=>a.key===b.key&&a.label===b.label&&a.strength===b.strength))?.key??'';
   if(auto&&this.ready)void this.find();
 }
 reset(){
   clearTimeout(this.scrollTask);this.change({draft:eventDraft.parse({}),area:''});this.cache.clear();this.message.reset();
   this.previous=this.origin=this.applied=undefined;this.result.set(null);this.turns.set([]);this.away=false;
 }
 private scrollTask?:ReturnType<typeof setTimeout>;
 reading=0;
 scroll(selector:string){
   const el=this.feed.nativeElement;
   clearTimeout(this.scrollTask);
   const reading=this.reading;
   this.scrollTask=setTimeout(()=>{if(reading===this.reading)el.querySelector(selector)?.scrollIntoView({block:'start'})},40);
 }
 say(message:string,user=false){
   if(message)this.turns.update(t=>[...t,{message,user}]);
   this.scroll('.turn:last-child');
 }
 budget(){this.pending={kind:'groupBudget'};this.say('What is your budget for everyone? Try “Around €250” or “Maximum €250”.')}
 async send(retry=''){
   const message=retry||this.message.value.trim();
   if(!message||this.busy())return;
   if(!retry){this.say(message,true);this.message.reset()}
   this.stop();this.undo=undefined;
   const job=this.job=new AbortController();
   this.busy.set('Reading your plans…');

   const q:PlanRequest={message,criteria:this.d,revision:this.revision,pendingQuestion:this.pending,hasCurrentResults:!!this.result()};
   try{
     const r=planResponse.parse(JSON.parse(await post('plan',q,job.signal)));
     if(job.signal.aborted||q.revision!==this.revision)return;
     if(r.revision!==q.revision)throw Error();
     const draft=eventDraft.parse({...this.d,...r.patch});
     const changed=JSON.stringify(draft)!==JSON.stringify(this.d);
     if(changed)this.change({draft,area:r.place?r.place.label+' and surroundings':this.area},false);
     this.busy.set('');this.pending=r.pendingQuestion;
     this.say(r.reply);
     if(this.ready&&(changed||r.searchRequested))void this.find();
   }catch{
     if(!job.signal.aborted){this.busy.set('');this.retryMessage=message;this.error.set('Chat unavailable. Edit preferences or retry.')}
   }
 }
 widen(){
   const target=this.result()?.wideningTarget;
   if(!target||this.stale||this.busy())return;
   const old=this.selection;
   this.change({draft:{...this.d,location:target,locationPreference:null},area:'Bonn and surroundings'});
   this.origin=old;
 }
 back(){
   const old=this.origin;if(!old||this.busy())return;
   this.change({area:old.area,draft:{...this.d,location:old.draft.location,locationPreference:old.draft.locationPreference}});
   this.origin=undefined;
 }
 async find(page=false){
   if(!this.ready||this.busy()||page&&this.stale)return;
   const old=this.result();
   const position=this.reading;
   const req:SearchRequest=page?{...this.applied!,cursor:old?.nextCursor}:{criteria:explorationCriteria.parse(this.d),revision:this.revision};
   clearTimeout(this.scrollTask);
   this.stop();this.pending=undefined;this.retryPage=page;
   const job=this.job=new AbortController();this.busy.set('Finding activities…');
   try{
     const r=await search(req,job.signal);
     if(job.signal.aborted||this.revision!==req.revision)return;
     if(page&&old){
       // Preserve the reader's viewport across DOM growth and footer changes.
       const feed=this.feed.nativeElement;
       const top=feed.scrollTop;
       const reading=this.reading;
       requestAnimationFrame(()=>{if(!job.signal.aborted&&this.reading===reading)feed.scrollTop=top});
       for(const key of ['recommendations','needsConfirmation'] as const){
         const seen=new Set(old[key].map(c=>c.offeringId));
         r[key]=[...old[key],...r[key].filter(c=>!seen.has(c.offeringId))];
       }
     }else{
       this.applied=req;this.dismissed=false;
       const summary=this.chips.map(b=>b.label+(b.strength?' ('+(b.key==='location'?b.strength:strengths[b.strength])+')':'')).join(' · ');
       const scope=r.area.mode==='metroWide'?'the Bonn area':this.area.split(' and ')[0];
       const message=r.eligibleVenueCount+' '+(r.eligibleVenueCount===1?'venue':'venues')+' in '+scope;
       this.turns.update(list=>[...list.map(t=>t.current?{...t,current:false}:t),
         {current:true,message,summary:summary+' · '+r.eligibleOfferingCount+' activities · '+(r.needsConfirmationOfferingCount??'Unknown')+' needing confirmation'}]);
       if(this.reading===position)this.scroll('#current');
     }
     this.result.set(r);this.busy.set('');
   }catch(e){
     if(job.signal.aborted)return;
     const status=(e as Error).message;
     if(status==='409')this.retryPage=false;
     this.busy.set('');this.error.set(status==='409'?'Results changed. Restart from page one.':status==='422'?'Review your area and preferences.':'Search unavailable. Try again.');
   }
 }
 retry(){if(this.retryMessage)void this.send(this.retryMessage);else void this.find(this.retryPage)}
 get reasons(){
   return this.result()?.limitingReasons.filter(r=>r.reasonCode!=='occasion').sort((a,b)=>b.count-a.count).slice(0,2).map(r=>labels[r.reasonCode]??'Activity conditions').join(', ');
 }
 get needsAdults(){const r=this.result();return this.d.adultCount===null&&r&&[...r.recommendations,...r.needsConfirmation].some(c=>c.price.unresolvedCharges.includes('adult_count'))}
}
