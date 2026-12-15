/* Byam - guest mode and sign-in gate (runs before anything reads storage) */
(function(){
  try{
    if(sessionStorage.getItem("byamGuest")==="1"){
      Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return sessionStorage;}});
    }
  }catch(e){}
  try{
    if(sessionStorage.getItem("byamGuest")==="1") return;
    var g=document.createElement("div");
    g.id="byamGate";
    g.style.cssText="position:fixed;inset:0;z-index:20000;background:#0a1119;color:#fff;display:flex;align-items:center;justify-content:center;font:600 18px Barlow,system-ui,sans-serif;overflow:auto";
    g.innerHTML='<div id="byamGateBox" style="text-align:center;letter-spacing:.2em">BYAM</div>';
    document.body.appendChild(g);
    setTimeout(function(){
      var x=document.getElementById("byamGate");
      if(x&&!x.getAttribute("data-ready")){
        if(localStorage.getItem("byamSeen")==="1"&&navigator.onLine===false){ x.remove(); }
        else{
          document.getElementById("byamGateBox").innerHTML='<div style="padding:24px;max-width:320px;letter-spacing:0;font-weight:500;font-size:15px">Cannot reach sign-in right now. Check your connection.<br><br><button id="byamOff" style="width:100%;padding:13px;border-radius:12px;border:0;background:#ff7a1a;color:#fff;font:600 15px Barlow,system-ui,sans-serif">Continue as guest</button></div>';
          document.getElementById("byamOff").onclick=function(){ sessionStorage.setItem("byamGuest","1"); location.reload(); };
        }
      }
    },12000);
  }catch(e){}
})();
/* Byam - shared data and helpers */
(function(){
"use strict";

var STORE_KEY = "ftStateV1";
var EQUIP_FLAG = "ftEquipDefaultV2";

function defState(){
  return {
    equipment: true,           // true = dumbbells + bar (he has the gear), false = bodyweight
    startDate: null,           // plan start date YYYY-MM-DD (for supplement phases)
    ticks: {},                 // "<week>|<day>|<itemId>" -> true
    habits: {},                // "<date>|<habitId>" -> true
    meals: {},                 // "<date>|<mealItemId>" -> true
    football: {},              // "<week>|<day>" -> true
    sessions: [],              // {date, day, seconds, ts}
    activeSession: null,       // {day, date, startTs}
    weights: [],               // {date, kg}
    startKg: null,             // start weight, set at first sign-in
    profile: null              // {name, age, heightCm, weightKg, goalKg}
  };
}

function load(){
  var s;
  try{
    var raw = localStorage.getItem(STORE_KEY);
    if(!raw){ s = defState(); }
    else{
      s = JSON.parse(raw);
      var d = defState();
      for(var k in d){ if(!(k in s)) s[k]=d[k]; }
    }
  }catch(e){ s = defState(); }
  // One-time switch: his dumbbells and pull-up bar have arrived, so the
  // equipment plan becomes the default even on a device with a saved state.
  try{
    if(!localStorage.getItem(EQUIP_FLAG)){
      s.equipment = true;
      localStorage.setItem(EQUIP_FLAG,"1");
      save(s);
    }
  }catch(e){}
  return s;
}
function save(s){ localStorage.setItem(STORE_KEY, JSON.stringify(s)); }

var DAYS = ["sun","mon","tue","wed","thu","fri","sat"];
var DAY_SHORT = {sun:"Sun",mon:"Mon",tue:"Tue",wed:"Wed",thu:"Thu",fri:"Fri",sat:"Sat"};

function pad(n){ return (n<10?"0":"")+n; }
function dateStr(d){ return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
function todayStr(){ return dateStr(new Date()); }
function dayKeyOf(dateStrV){
  var p = dateStrV.split("-");
  var d = new Date(+p[0], +p[1]-1, +p[2]);
  return DAYS[d.getDay()];
}
function todayDayKey(){ return DAYS[new Date().getDay()]; }
function weekKey(dateStrV){
  var p = (dateStrV||todayStr()).split("-");
  var d = new Date(+p[0], +p[1]-1, +p[2]);
  // ISO week
  var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  var dayNum = (t.getUTCDay()+6)%7;
  t.setUTCDate(t.getUTCDate()-dayNum+3);
  var firstThu = new Date(Date.UTC(t.getUTCFullYear(),0,4));
  var fdayNum = (firstThu.getUTCDay()+6)%7;
  firstThu.setUTCDate(firstThu.getUTCDate()-fdayNum+3);
  var week = 1 + Math.round((t-firstThu)/(7*24*3600*1000));
  return t.getUTCFullYear()+"-W"+pad(week);
}
function fmtDur(sec){
  sec = Math.round(sec);
  var h = Math.floor(sec/3600), m = Math.round((sec%3600)/60);
  if(h>0) return h+" h "+m+" min";
  if(m>0) return m+" min";
  return sec+" sec";
}
function fmtClock(sec){
  sec = Math.floor(sec);
  var h = Math.floor(sec/3600), m = Math.floor((sec%3600)/60), s = sec%60;
  if(h>0) return h+":"+pad(m)+":"+pad(s);
  return pad(m)+":"+pad(s);
}
function niceDate(dateStrV){
  var p = dateStrV.split("-");
  var d = new Date(+p[0], +p[1]-1, +p[2]);
  var M = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return M[d.getMonth()]+" "+d.getDate();
}

/* ---------------- PLAN DATA ---------------- */

var NOTES = [
  {t:"Football swap rule", d:"Whenever a 5v5, 6v6 or 7v7 football match is confirmed on any day, swap that day's planned session for the game and continue the schedule the next day."},
  {t:"Rep range", d:"Stay in the 5-8 rep zone on the main strength moves, using a hard leverage or strict tempo, not 15-20+ pump reps."},
  {t:"Tempo", d:"Lower with control over 3 full seconds, pause briefly at the bottom, and drive up crisply."},
  {t:"Rest", d:"Rest 90 seconds between main strength sets so every set is high quality."},
  {t:"Effort cap", d:"Stop 1-2 reps short of sloppy form failure."},
  {t:"Dumbbell safety", d:"Keep loads moderate, about 5-8 kg per hand, so the PVC bars and threads do not flex, strip or crack. Check the red spin-lock collars are snug before every set, without over-tightening."},
  {t:"Foam extender bar", d:"Use it only for light-to-moderate curls, rows or floor presses. Never for heavy deadlifts or overhead loads that stress the center joint."},
  {t:"Floor care", d:"Set weights down gently on tile. Use a mat or folded towel underneath."},
  {t:"Heaviest tension", d:"Let bodyweight and pull-up bar moves carry the heaviest tension."}
];

function ex(id,name,muscle,dose,steps,vids,group){
  return {id:id,name:name,muscle:muscle,dose:dose,steps:steps,vids:vids||[],group:group||null};
}
function V(id,label){ return {id:id,label:label}; }

var BUILTIN = {
  sun:{
    name:"Sunday", title:"Full Rest & Recovery", sub:"Complete physical rest", type:"rest",
    items:[
      {id:"rest", text:"Complete physical rest. Light walking only.", hint:"No training today. Let your body recover."},
      {id:"water", text:"Hydration: 3-3.5 L water", hint:"Keep sipping through the day."},
      {id:"targets", text:"Hit your protein target", hint:"110-130 g protein from home food."}
    ]
  },
  mon:{
    name:"Monday", title:"Upper Push (Density Focus)", sub:"Free day · shoulders, chest, triceps · 5 moves", type:"workout",
    equip:[
      ex("pike-feet-up","Pike Push-Ups (Feet Elevated)","Shoulders","4 sets × 6-8 reps",
        ["Put your feet on a sturdy bed or chair, hands on the floor, hips high so your body makes an upside-down V.",
         "Lower your head toward the floor for 3 seconds, pause briefly, then push up crisply."],
        [V("shEnAXgc9y4","Form video")]),
      ex("db-floor-press","Dumbbell Floor Press","Chest & arms","4 sets × 6-8 reps (~6-8 kg per hand)",
        ["Lie on your back on a mat or folded towel, knees bent, a dumbbell in each hand with upper arms on the floor at 45 degrees.",
         "Lower for 3 seconds until your elbows touch the floor, pause 1 second, then press up."],
        [V("Bx4QPVH-J1g","Form video")]),
      ex("diamond","Diamond Push-Ups","Back of arms (triceps)","3 sets × 8-10 reps",
        ["Hands close together under your chest, thumbs and index fingers making a diamond. Lower slowly with elbows tucked.",
         "Stop 1 rep short of failure. Drop to your knees if your form breaks."],[]),
      ex("lateral-raises","Strict DB Lateral Raises + Wall Isometric Hold","Shoulders","3 sets × 10-12 reps (~5-6 kg per hand)",
        ["Stand tall, a dumbbell in each hand, raise your arms out to the sides to shoulder height with no swinging, and lower slowly.",
         "After the final set: stand side-on to a wall, press the back of your hand into it as if raising your arm, and hold for 15 seconds per arm."],[])
      ,ex("finisher","Optional Finisher: Neck Isometrics + Finger Flashes","Neck & grip","Neck: 2 sets × 15 sec per side (60% effort) · Fingers: 3 sets × 60 fast reps",
        ["Neck: press your palm against your forehead, back of head and each side of your head, with no movement, for 15 seconds each, at about 60% effort. Never jerk.",
         "Finger flashes: make a tight fist, snap your fingers wide open, and repeat fast for 60 reps.",
         "Meal prep bonus: boil soya chunks, eggs or other protein portions for your upcoming college days."],[])
    ],
    body:[
      ex("pike-feet-up","Pike Push-Ups (Feet Elevated)","Shoulders","4 sets × 6-8 reps",
        ["Feet on a sturdy bed or chair, hips high in an upside-down V.",
         "Lower your head toward the floor for 3 seconds, pause, then push up."],
        [V("shEnAXgc9y4","Form video")]),
      ex("db-floor-press","Decline Push-Ups (instead of floor press)","Chest & arms","4 sets × 6-8 reps",
        ["Feet on a bed or chair, hands on the floor, body straight. Lower for 3 seconds, pause, push up."],[]),
      ex("diamond","Diamond Push-Ups","Back of arms (triceps)","3 sets × 8-10 reps",
        ["Hands close together under your chest. Lower slowly with elbows tucked. Stop 1 rep short of failure."],[]),
      ex("lateral-raises","Wall Isometric Lateral Hold","Shoulders","3 sets × 15 sec per arm",
        ["Stand side-on to a wall, press the back of your hand into it as if raising your arm, and hold steady."],[])
      ,ex("finisher","Optional Finisher: Neck Isometrics + Finger Flashes","Neck & grip","Neck: 2 sets × 15 sec per side (60% effort) · Fingers: 3 sets × 60 fast reps",
        ["Neck: press your palm against your forehead, back of head and each side of your head, with no movement, for 15 seconds each, at about 60% effort. Never jerk.",
         "Finger flashes: make a tight fist, snap your fingers wide open, and repeat fast for 60 reps.",
         "Meal prep bonus: boil soya chunks, eggs or other protein portions for your upcoming college days."],[])
    ]
  },
  tue:{
    name:"Tuesday", title:"Morning Cycling", sub:"Before college", type:"cycle",
    items:[
      {id:"ride", text:"35-40 minute steady, brisk ride before college", hint:"Firm but comfortable pace."},
      {id:"snack", text:"Small bite 15-20 minutes beforehand", hint:"A banana or a few soaked dates with water."}
    ]
  },
  wed:{
    name:"Wednesday", title:"Upper Pull + Arms & Forearms", sub:"Back, biceps, forearms · 5 moves", type:"workout",
    equip:[
      ex("back-widows","Back Widows (warm-up)","Upper back & posture","2 sets × 12 reps",
        ["Lie face down, arms bent at your sides like a goalpost. Lift your chest slightly, squeeze your shoulder blades together hard for 2 seconds, and slide your arms back toward your hips."],[]),
      ex("pullups","Strict Pull-Ups (or slow 4s negatives)","Upper back & V-taper","4 sets × 5-8 reps",
        ["Grip the doorway bar slightly wider than shoulders. Pull your chest up with no kicking, and lower for a slow count.",
         "If full reps are too heavy, jump up and lower yourself for 4 seconds."],
        [V("I3vH43n7n2Q","Pull-up form"), V("gbPURTSxQLY","Slow lowers (beginner)")]),
      ex("one-arm-row","One-Arm DB Row","Mid-back","4 sets × 6-8 reps per arm (~7-8 kg)",
        ["Place one knee and one hand on your bed or a sturdy chair so your back is flat.",
         "Pull the dumbbell to your hip, squeeze your back, and lower for 3 seconds."],
        [V("epSR-ma7BsY","Form video")]),
      ex("curls","Light Extender Bar Curls or Self-Resisted Curls","Biceps","3 sets × 6-8 strict reps",
        ["Elbows pinned at your sides, no swinging, slow 3-second lowering. Use the foam extender bar with light weight only.",
         "Or curl one hand against the resistance of the other hand."],
        [V("b0pZWf3vfRk","Bicep curl form")]),
      ex("wrists","Self-Resisted Wrist Curls & Extensions","Forearms","3 sets × 12 reps each way",
        ["Rest your forearm on your thigh, palm up, and curl your wrist up while the other hand pushes down. Flip palm down for extensions. Moderate pressure only."],[])
    ],
    body:[
      ex("back-widows","Back Widows (warm-up)","Upper back & posture","2 sets × 12 reps",
        ["Face down, arms like a goalpost, lift your chest slightly, squeeze your shoulder blades for 2 seconds and slide your arms back."],[]),
      ex("pullups","Strict Pull-Ups (or slow 4s negatives)","Upper back & V-taper","4 sets × 5-8 reps",
        ["Grip the doorway bar slightly wider than shoulders. Pull up with no kicking, lower slowly."],
        [V("I3vH43n7n2Q","Pull-up form"), V("gbPURTSxQLY","Slow lowers (beginner)")]),
      ex("one-arm-row","Under-Table Rows","Mid-back","4 sets × 6-8 reps",
        ["Lie under a sturdy table, grip the edge, pull your chest up to it, lower for 3 seconds."],
        [V("OYUxXMGVuuU","Form video")]),
      ex("curls","Self-Resisted Curls","Biceps","3 sets × 6-8 strict reps",
        ["Curl one hand up while the other hand pushes down against it. Slow 3-second lowering."],[]),
      ex("wrists","Self-Resisted Wrist Curls & Extensions","Forearms","3 sets × 12 reps each way",
        ["Forearm on your thigh, the other hand resists the moving hand. Moderate pressure only."],[])
    ]
  },
  thu:{
    name:"Thursday", title:"Legs & Posterior Chain", sub:"Thighs, glutes, calves, core · 4 moves", type:"workout",
    equip:[
      ex("bulgarian","Bulgarian Split Squats","Thighs & glutes","3 sets × 6-8 reps per leg (bodyweight or light/moderate DBs)",
        ["Put your back foot on a bed or chair behind you. Lower your back knee toward the floor for 3 seconds, front heel flat, then push up through the front heel."],
        [V("m8mQ_92_Ylg","Split squat form")]),
      ex("sl-bridge","Single-Leg Glute Bridge / Hip Thrust","Glutes","3 sets × 8-10 reps per leg (DB resting on hips)",
        ["Lie on your back, one foot flat, the other leg straight. Drive your hips up and squeeze at the top, then lower slowly. Rest a dumbbell on your hips when it gets easy."],
        [V("wPM8icPu6H8","Glute bridge form")]),
      ex("sl-calf","Single-Leg Calf Raises","Calves","3 sets × 12 reps per leg (~6-8 kg DB, 2s pause)",
        ["Hold one dumbbell, rise high on one foot, pause 2 seconds at the top, and lower slowly."],
        [V("k8ipHzKeAkQ","Form video")]),
      ex("hollow","Hollow Body Hold","Core","3 sets × 45 sec",
        ["Lie on your back, press your lower back into the floor, lift your shoulders and straight legs a few inches, and hold. Bend your knees to make it easier."],[])
    ],
    body:[
      ex("bulgarian","Bulgarian Split Squats (bodyweight)","Thighs & glutes","3 sets × 6-8 reps per leg",
        ["Back foot on a bed or chair. Lower for 3 seconds, then push up through the front heel."],
        [V("m8mQ_92_Ylg","Split squat form")]),
      ex("sl-bridge","Single-Leg Glute Bridge","Glutes","3 sets × 8-10 reps per leg",
        ["One foot flat, other leg straight. Drive your hips up, squeeze, lower slowly."],
        [V("wPM8icPu6H8","Glute bridge form")]),
      ex("sl-calf","Single-Leg Calf Raises","Calves","3 sets × 12 reps per leg (2s pause)",
        ["Rise high on one foot, pause 2 seconds, lower slowly."],
        [V("k8ipHzKeAkQ","Form video")]),
      ex("hollow","Hollow Body Hold","Core","3 sets × 45 sec",
        ["Lower back pressed into the floor, shoulders and straight legs a few inches up. Hold."],[])
    ]
  },
  fri:{
    name:"Friday", title:"Cycling + Core Armor", sub:"Day 1 · hard ride, then core", type:"cycle",
    items:[
      {id:"ride", text:"35-45 min hard ride: 10 min warm-up, 20 min fast tempo / sprint intervals, 10 min cool-down", hint:"Push the middle 20 minutes."},
      {id:"hollow", text:"Hollow Body Hold: 3 sets × 45 sec (15 sec rest)", hint:"Lower back pressed into the floor. Bend your knees to make it easier."},
      {id:"taps", text:"Plank with Shoulder Taps: 3 sets × 20 slow taps", hint:"Tap each shoulder without rocking your hips."},
      {id:"legraise", text:"Lying Leg Raises: 3 sets × 12 reps (3s slow lowering, heels off floor)", hint:"Keep your lower back pressed down."}
    ]
  },
  sat:{
    name:"Saturday", title:"Full-Body Density & Grip", sub:"Pull, push, legs, grip · 4 moves", type:"workout",
    equip:[
      ex("pullups-s","Strict Pull-Ups or Chin-Ups","Back & arms","4 sets × 5-8 reps (dead hang start)",
        ["Start from a full dead hang. Pull your chest to the bar with no kicking, lower for 3 seconds."],
        [V("I3vH43n7n2Q","Pull-up form"), V("gbPURTSxQLY","Slow lowers (beginner)")]),
      ex("archer","Archer Push-Ups (or Feet-Elevated Push-Ups)","Chest & shoulders","3 sets × 6-8 reps per side",
        ["Hands wide. Lower toward one hand while the other arm stays long and straight, then push up and switch sides.",
         "Too hard? Do feet-elevated push-ups instead. Stop if a wrist or elbow feels sharp."],[]),
      ex("sl-rdl","Single-Leg RDL or Split Squat","Legs & balance","3 sets × 6-8 per leg (1 DB, ~6-8 kg)",
        ["Hold one dumbbell. Hinge forward on one leg, back flat, other leg reaching back, then stand tall. Or do a split squat holding the dumbbell."],
        [V("hu3jRvTc_po","RDL form")]),
      ex("grip","Dead Hang or Farmer's Carry","Grip & forearms","3 sets × 30-45 sec (moderate DBs)",
        ["Hang from the bar with straight arms, or walk holding a moderate dumbbell in each hand with tall posture. Keep the loads PVC-safe."],[])
    ],
    body:[
      ex("pullups-s","Strict Pull-Ups or Chin-Ups","Back & arms","4 sets × 5-8 reps (dead hang start)",
        ["Full dead hang start. Chest to the bar, lower for 3 seconds."],
        [V("I3vH43n7n2Q","Pull-up form"), V("gbPURTSxQLY","Slow lowers (beginner)")]),
      ex("archer","Archer Push-Ups (or Feet-Elevated Push-Ups)","Chest & shoulders","3 sets × 6-8 reps per side",
        ["Hands wide, lower toward one hand with the other arm straight, push up and switch."],[]),
      ex("sl-rdl","Split Squat (bodyweight)","Legs","3 sets × 6-8 per leg",
        ["Step one foot forward, lower your back knee toward the floor, push through the front heel."],
        [V("m8mQ_92_Ylg","Split squat form")]),
      ex("grip","Dead Hang","Grip & forearms","3 sets × 30-45 sec",
        ["Hang from the bar with straight arms and a tight core."],[])
    ]
  }
};

/* ---------------- FOOD DATA ---------------- */

var HABITS = [
  {id:"h1", text:"Drank 3-3.5 liters of water"},
  {id:"h2", text:"Hit protein: eggs, soya, chicken/fish/paneer, dal + curd"},
  {id:"h3", text:"No sugary drinks, fried evening snacks or late-night binges"},
  {id:"h4", text:"Completed scheduled workout / cycling / football"},
  {id:"h5", text:"Dinner finished 2-3 hours before sleep"}
];

var MEALS = [
  {id:"anchors", name:"Daily home protein anchors", when:"target 110-130 g protein a day", items:[
    {id:"a1", text:"4-6 whole eggs (or 2 whole + 4 egg whites): about 24-36 g protein"},
    {id:"a2", text:"50-60 g dry soya chunks (boiled, squeezed dry, cooked in a simple homestyle sabzi without packet masalas): about 26-30 g protein"},
    {id:"a3", text:"150-200 g chicken breast, fish or paneer at lunch/dinner: about 30-40 g protein"},
    {id:"a4", text:"Dal + curd (dahi) + normal rice/roti portions: about 20-25 g protein"}
  ]},
  {id:"habits", name:"Lean & non-puffy eating habits", when:"every day", items:[
    {id:"e1", text:"Keep dinner portions of rice/roti moderate and finish 2-3 hours before sleep"},
    {id:"e2", text:"Drink 3-3.5 liters of water daily"},
    {id:"e3", text:"Avoid sugary drinks, fried evening snacks, and heavy late-night salt/carb binges"}
  ]}
];

var PROTEIN_SOURCES = [
  {n:"Whole eggs", d:"About 6 g protein per egg. 4-6 a day, or 2 whole + 4 whites."},
  {n:"Dry soya chunks", d:"50-60 g a day, boiled and squeezed dry, in a simple sabzi."},
  {n:"Chicken breast, fish or paneer", d:"150-200 g at lunch or dinner."},
  {n:"Dal + curd + rice/roti", d:"About 20-25 g protein with normal portions."}
];

var PHASES = [
  {id:"p1", fromWeek:1, toWeek:1, tag:"Week 1", name:"100% home protein, zero supplements",
   lines:["Take no supplements. All protein comes from home food.",
          "Target 110-130 g protein a day, 3-3.5 L water. Goal: steady fat loss toward 70 kg."]},
  {id:"p2", fromWeek:2, toWeek:999, tag:"Week 2 upgrade", name:"Add 1 scoop of whey",
   lines:["Introduce 1 scoop of whey protein to replace a heavy food portion, or to cover busy college afternoons."]}
];

var SKIP = ["Sugary drinks","Fried evening snacks","Heavy late-night salt/carb binges"];


/* ---------------- CUSTOM ROUTINE ---------------- */
var ORDER = ["mon","tue","wed","thu","fri","sat","sun"];
var FULL_NAME = {sun:"Sunday",mon:"Monday",tue:"Tuesday",wed:"Wednesday",thu:"Thursday",fri:"Friday",sat:"Saturday"};
function doseText(it){
  var a=[];
  if(it.sets) a.push(it.sets+(it.sets==1?" set":" sets"));
  if(it.reps) a.push(it.reps+(it.reps==1?" rep":" reps"));
  var s=a.join(" × ");
  if(it.timer) s += (s?" · ":"")+fmtTimer(it.timer);
  return s;
}
function fmtTimer(sec){
  sec=Math.round(sec); var m=Math.floor(sec/60), r=sec%60;
  return m>0 ? (m+" min"+(r?" "+r+" sec":"")) : (r+" sec");
}
function planFor(S){
  if(recoveryOn(S)) return RECOVERY;
  var r = S && S.routine;
  if(!r || !r.days) return BUILTIN;
  var out = {};
  DAYS.forEach(function(k){
    var d = r.days[k] || {title:"",items:[]};
    var items = (d.items||[]).filter(function(i){ return i && i.name; });
    var title = (d.title||"").trim();
    if(!items.length){
      out[k] = {name:FULL_NAME[k], title:title||"Rest day", sub:title?"No exercises added yet":"Nothing planned", type:"rest", custom:true, items:[]};
    } else {
      var list = items.map(function(i){
        return {id:i.id, name:i.name, muscle:"", dose:doseText(i), steps:[], vids:[], group:null, timer:i.timer||0};
      });
      out[k] = {name:FULL_NAME[k], title:title||"Workout", sub:items.length+(items.length==1?" exercise":" exercises"), type:"workout", custom:true, equip:list, body:list};
    }
  });
  return out;
}
function newId(){ return "x"+Math.random().toString(36).slice(2,8)+Date.now().toString(36).slice(-3); }
/* start a builder draft from whatever the user has now */
function routineDraft(S){
  var days = {};
  var r = S && S.routine;
  if(r && r.days){
    ORDER.forEach(function(k){
      var d=r.days[k]||{title:"",items:[]};
      days[k]={title:d.title||"", items:(d.items||[]).map(function(i){ return {id:i.id||newId(),name:i.name||"",sets:i.sets||"",reps:i.reps||"",timer:i.timer||""}; })};
    });
  } else if(S && S.profile && !S.needsRoutine){
    /* built-in plan: prefill names so it can be rebuilt */
    ORDER.forEach(function(k){
      var d=BUILTIN[k], list=[];
      if(d.type==="workout") list=(S.equipment?d.equip:d.body).map(function(e){ return {id:e.id,name:e.name,sets:"",reps:"",timer:""}; });
      else list=(d.items||[]).map(function(e){ return {id:e.id,name:e.text.split(":")[0].replace(/\s*\(.*$/,""),sets:"",reps:"",timer:""}; });
      days[k]={title:d.title,items:list};
    });
  } else {
    ORDER.forEach(function(k){ days[k]={title:"",items:[]}; });
  }
  return days;
}

/* ---------------- RECOVERY MODE (after the Dec 12 scooty accident) ---------------- */
/* Nothing in his normal plan is deleted. While recovery mode is on, the app shows a
   no-cycling, no-gripping week instead. It switches itself on for his account until
   RECOVERY_UNTIL, and it can be left from the You page at any time. */
var RECOVERY_OWNER = "debashishthakuria02@gmail.com";
var RECOVERY_UNTIL = "2026-12-20";

var RECOVERY_NOTES = [
  {t:"Why this week is different", d:"Your hand and face are still healing after the scooty accident. This week drops cycling and every move that puts weight on the scraped hand or pulls on the healing skin: no push-ups, no dumbbells, no pull-up bar, no planks."},
  {t:"Keep the effort easy", d:"Every set should feel easy to moderate and you should be able to breathe normally right through it. Hard straining is the thing to avoid while the swelling in your face settles."},
  {t:"Nothing face-down", d:"No move where your face, cheek or chin presses into the floor, a bed or a mat."},
  {t:"No football this week", d:"Heading the ball, falls and dirt in the scrapes are the easy ways to set the healing back. Skip matches until the skin has closed."},
  {t:"Your normal plan is safe", d:"Nothing has been deleted. Your Athletic Density plan comes back exactly as it was when you leave recovery mode."},
  {t:"Check the hand", d:"Once the scab has closed and gripping does not hurt, leave recovery mode from your page and carry on where you were."},
  {t:"Food and water still count", d:"3-3.5 L water and 110-130 g protein a day. Healing skin needs both."}
];

function recoveryOn(S){
  if(!S) return false;
  if(S.recovery === false) return false;
  if(S.recovery === true) return true;
  var em = "";
  try{ em = localStorage.getItem("byamEmail") || ""; }catch(e){ return false; }
  if(em !== RECOVERY_OWNER) return false;
  return todayStr() <= RECOVERY_UNTIL;
}

function rex(id,name,muscle,dose,steps,timer){
  var e = ex(id,name,muscle,dose,steps,[],null);
  if(timer) e.timer = timer;
  return e;
}
function rday(k,title,sub,list){
  return {name:FULL_NAME[k], title:title, sub:sub, type:"workout", recovery:true, equip:list, body:list};
}

var WALK20 = function(){ return rex("easy-walk","Easy Walk","Legs & lungs","20-30 min at a comfortable pace",
  ["Walk at a pace where you can still talk in full sentences. This is your replacement for the ride.",
   "Any time of day is fine. Wear footwear that does not rub the scrapes."]); };
var WALK25 = function(){ return rex("easy-walk","Easy Walk","Legs & lungs","25-30 min at a comfortable pace",
  ["Walk at a pace where you can still talk in full sentences. This is your replacement for the ride.",
   "Any time of day is fine. Keep it easy, this is not a workout."]); };
var SQUAT = function(sets){ return rex("bw-squat","Bodyweight Squats (Sit-to-Stand)","Thighs","2 sets × "+sets+" slow reps",
  ["Stand in front of a chair or the edge of your bed, feet about shoulder width apart, arms straight out in front for balance.",
   "Push your hips back and sit down slowly over 3 seconds until you touch the seat.",
   "Stand back up without pushing off your knees. If you need a hand, use only the good one."]); };
var BRIDGE = function(sets){ return rex("glute-bridge","Glute Bridge","Hips & lower back","3 sets × "+sets+" reps",
  ["Lie on your back, knees bent, feet flat on the floor, arms resting on the floor by your sides.",
   "Push through your heels and lift your hips until your body makes a straight line from knees to shoulders.",
   "Squeeze for 1 second at the top, then lower slowly. No dumbbell on your hips this week."]); };
var CALF = function(sets){ return rex("calf-raise","Standing Calf Raises","Calves","2 sets × "+sets+" reps",
  ["Stand near a wall and rest only your fingertips on it with the good hand, for balance.",
   "Rise up onto the balls of both feet, pause 1 second at the top, then lower slowly.",
   "No dumbbell this week. Both feet stay on the floor."]); };
var DEADBUG = function(sets){ return rex("dead-bug","Dead Bug","Tummy (core)","3 sets × "+sets+" per side",
  ["Lie on your back with your knees bent up over your hips and your arms straight up toward the ceiling.",
   "Press your lower back gently into the floor and keep it there the whole time.",
   "Slowly lower your right arm and your left leg toward the floor, then bring them back.",
   "Swap sides. Move slowly and keep breathing. Your hands never press on anything."]); };
var LEGLOWER = function(sets){ return rex("leg-lowers","Bent-Knee Leg Lowers","Tummy (core)","3 sets × "+sets+" reps",
  ["Lie on your back with your knees bent and pulled up over your hips, arms resting by your sides.",
   "Press your lower back into the floor.",
   "Lower both feet slowly toward the floor over 3 seconds, stop just before they touch, then bring them back up."]); };
var HOLLOW = function(sec){ return rex("hollow-side","Hollow Body Hold (Arms by Your Sides)","Tummy (core)","3 sets × "+sec+" sec",
  ["Lie on your back with your arms straight down by your sides.",
   "Press your lower back into the floor, then lift your shoulders and your straight legs a few inches off the floor.",
   "Hold and keep breathing. Bend your knees to make it easier."], sec); };

var RECOVERY = {
  sun:{ name:"Sunday", title:"Full Rest & Recovery", sub:"Recovery week · complete rest", type:"rest", recovery:true,
    items:[
      {id:"rest", text:"Complete physical rest. Light walking only.", hint:"Nothing to train today. Let the hand and face heal."},
      {id:"water", text:"Hydration: 3-3.5 L water", hint:"Keep sipping through the day."},
      {id:"targets", text:"Hit your protein target", hint:"110-130 g protein from home food."},
      {id:"check", text:"Hand check: scab closed and gripping pain-free?", hint:"If yes, open your page and leave recovery mode. Your normal plan comes back exactly as it was."}
    ]},
  mon: rday("mon","Recovery · Easy Legs & Walk","No cycling, no gripping, nothing face-down · easy effort",[
    WALK20(), SQUAT(10), BRIDGE(12), CALF(15)
  ]),
  tue: rday("tue","Recovery · Legs & Core, Easy","No cycling today · no gripping · easy effort",[
    WALK25(), SQUAT(10), DEADBUG(6)
  ]),
  wed: rday("wed","Recovery · Core, No Hands","No pulling, no gripping · nothing face-down",[
    WALK25(), DEADBUG(8), LEGLOWER(10), HOLLOW(30),
    rex("shoulder-mobility","Gentle Shoulder Rolls & Arm Circles","Shoulders","2 sets × 10 each way",
      ["Stand tall and roll your shoulders slowly backwards 10 times, then forwards 10 times.",
       "Next make small circles with both arms, 10 each way, then bigger circles.",
       "No weights and no pushing into the sore hand. Stop if anything stings."])
  ]),
  thu: rday("thu","Recovery · Legs & Glutes","Bodyweight only · no dumbbells this week",[
    SQUAT(12), BRIDGE(12),
    rex("step-ups","Step-Ups on a Low Step","Thighs & balance","2 sets × 8 per leg",
      ["Use a low, stable step, like the bottom stair.",
       "Put the whole foot of one leg on the step and push up through that leg until you are standing tall.",
       "Step down slowly over 3 seconds. Rest the good hand lightly on a wall for balance only if you need it."]),
    rex("wall-sit","Wall Sit","Thighs","2 sets × 20-30 sec",
      ["Stand with your back flat against a wall and walk your feet out about a step and a half.",
       "Slide down until your knees are bent about halfway, like sitting on an invisible chair.",
       "Hold and breathe normally, then slide back up to rest."], 30),
    rex("sl-calf","Single-Leg Calf Raises","Calves","2 sets × 10 per leg",
      ["Stand near a wall with the fingertips of the good hand on it for balance only.",
       "Lift one foot off the floor, rise high on the other foot, pause 1 second, then lower slowly.",
       "Swap legs. No dumbbell this week."])
  ]),
  fri: rday("fri","Recovery · Core & Easy Walk","No ride today · no hands on the floor",[
    WALK25(), DEADBUG(10), LEGLOWER(10), HOLLOW(30),
    rex("neck-turns","Gentle Neck Turns (No Hand Pressure)","Neck","2 sets × 5 slow turns each way",
      ["Sit or stand tall and look straight ahead.",
       "Turn your head slowly to the right until you feel a gentle stretch, hold 3 seconds, then come back to the middle.",
       "Repeat to the left. Do not press on your forehead or head with your hand while the skin on your face is healing."])
  ]),
  sat: rday("sat","Recovery · Legs & Core, a Little More","Slightly longer session · still no gripping",[
    SQUAT(15),
    rex("split-squat","Split Squats (No Weights)","Thighs & hips","2 sets × 8 per leg",
      ["Stand tall with your arms relaxed by your sides.",
       "Step one foot forward and lower your back knee toward the floor over 3 seconds, keeping the front heel flat.",
       "Push through the front heel to stand up. Do all the reps on one leg, then swap."]),
    BRIDGE(15), CALF(20), HOLLOW(30), WALK20()
  ])
};

/* ---------------- NAV ---------------- */

var ICONS = {
  home:'<svg viewBox="0 0 24 24"><path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10.5V20h11v-9.5"/></svg>',
  food:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3"/></svg>',
  habits:'<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  rides:'<svg viewBox="0 0 24 24"><circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-8h5l3 8M10 8l2 8M9 8H7"/></svg>',
  user:'<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/></svg>',
  progress:'<svg viewBox="0 0 24 24"><path d="M5 20v-6"/><path d="M10 20V5"/><path d="M15 20v-9"/><path d="M20 20v-4"/></svg>'
};

function nav(active){
  var custom = false; try{ custom = !!load().routine; }catch(e){}
  function item(href,key,label){
    return '<a href="'+href+'" class="bnav-item'+(active===key?' on':'')+'">'+ICONS[key]+'<span>'+label+'</span></a>';
  }
  return '<div class="topbar"><div class="wrap">' +
    '<a class="brand" href="index.html">BYAM</a>' +
    '</div></div>' +
    '<nav class="bnav">' +
      item('index.html','home','Home') +
      (custom ? '' : item('food.html','food','Food')) +
      item('habits.html','habits','Habits') +
      item('rides.html','rides','Rides') +
      item('progress.html','progress','Progress') +
      item('user.html','user','You') +
    '</nav>';
}

function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;"); }

window.FT = {
  load:load, save:save, DAYS:DAYS, DAY_SHORT:DAY_SHORT,
  todayStr:todayStr, todayDayKey:todayDayKey, dayKeyOf:dayKeyOf, weekKey:weekKey,
  fmtDur:fmtDur, fmtClock:fmtClock, niceDate:niceDate,
  PLAN:planFor(load()), BUILTIN:BUILTIN, planFor:planFor, routineDraft:routineDraft, newId:newId, ORDER:ORDER, FULL_NAME:FULL_NAME, fmtTimer:fmtTimer, doseText:doseText, NOTES:NOTES, HABITS:HABITS, MEALS:MEALS,
  PROTEIN_SOURCES:PROTEIN_SOURCES, PHASES:PHASES, SKIP:SKIP,
  RECOVERY:RECOVERY, RECOVERY_NOTES:RECOVERY_NOTES, RECOVERY_OWNER:RECOVERY_OWNER,
  RECOVERY_UNTIL:RECOVERY_UNTIL, recoveryOn:recoveryOn,
  nav:nav, esc:esc
};
})();


;if("serviceWorker" in navigator){window.addEventListener("load",function(){navigator.serviceWorker.register("sw.js").catch(function(){});});}
