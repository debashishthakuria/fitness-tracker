/* Byam - guest mode and sign-in gate (runs before anything reads storage) */
(function(){
  try{
    if(sessionStorage.getItem("byamGuest")==="1"){
      Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return sessionStorage;}});
    }
  }catch(e){}
  try{
    if(sessionStorage.getItem("byamGuest")==="1") return;
    /* Returning signed-in user: draw the page from local data straight away and let
       the sync catch up behind it. The gate is only for a first run or a signed-out
       device, where there is nothing to show yet. */
    var seen = false, em = "";
    try{ seen = localStorage.getItem("byamSeen")==="1"; em = localStorage.getItem("byamEmail")||""; }catch(e){}
    if(seen && em) return;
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
    },20000);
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
    profile: null,             // {name, age, heightCm, weightKg, goalKg}
    plan: null,                // null = automatic ("density" = Athletic Density, "2027" = January challenge)
    place: "home",             // "home" | "gym" - which version of a session to show
    wins: {},                  // "<date>" -> "two wins, one per line"
    log: [],                   // exercise records: {id, k, e, n, d, w, t}
    logSeeded: false           // older ticks turned into dated records once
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
  var r = S && S.routine;
  if(!r || !r.days) return recoveryOn(S) ? recoveryPlan() : CHALLENGE;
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

/* ---------------- RECOVERY MODE ----------------
   An easier week for when you are healing from an injury or feeling beaten up.
   Nothing in the normal plan is deleted. While recovery mode is on, the app shows
   this low-impact week instead. Any signed-in user can turn it on or off from the
   You page, so it is a normal setting and not tied to one account. */

var RECOVERY_NOTES = [
  {t:"Why this week is different", d:"Recovery mode swaps the ride and every heavy or grip-heavy move for easy bodyweight work: no push-ups, no dumbbells, no pull-up bar, no planks."},
  {t:"Keep the effort easy", d:"Every set should feel easy to moderate and you should be able to breathe normally right through it. Hard straining is the thing to avoid."},
  {t:"Nothing face-down", d:"No move where your face, cheek or chin presses into the floor, a bed or a mat."},
  {t:"No football this week", d:"Skip matches and contact sport while you are healing. Falls and dirt in an open scrape are the easy ways to set healing back."},
  {t:"Your normal plan is safe", d:"Nothing has been deleted. Your Athletic Density plan comes back exactly as it was when you leave recovery mode."},
  {t:"Leave it when you are ready", d:"Once nothing hurts during easy movement, turn recovery mode off from your page and carry on where you were."},
  {t:"Food and water still count", d:"3-3.5 L water and 110-130 g protein a day. Healing needs both."}
];

function recoveryOn(S){
  return !!(S && S.recovery === true);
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
   "Any time of day is fine. Wear footwear that does not rub."]); };
var WALK25 = function(){ return rex("easy-walk","Easy Walk","Legs & lungs","25-30 min at a comfortable pace",
  ["Walk at a pace where you can still talk in full sentences. This is your replacement for the ride.",
   "Any time of day is fine. Keep it easy, this is not a workout."]); };
var SQUAT = function(sets){ return rex("bw-squat","Bodyweight Squats (Sit-to-Stand)","Thighs","2 sets × "+sets+" slow reps",
  ["Stand in front of a chair or the edge of your bed, feet about shoulder width apart, arms straight out in front for balance.",
   "Push your hips back and sit down slowly over 3 seconds until you touch the seat.",
   "Stand back up without pushing off your knees. Use a wall or the chair with one hand if you need balance."]); };
var BRIDGE = function(sets){ return rex("glute-bridge","Glute Bridge","Hips & lower back","3 sets × "+sets+" reps",
  ["Lie on your back, knees bent, feet flat on the floor, arms resting on the floor by your sides.",
   "Push through your heels and lift your hips until your body makes a straight line from knees to shoulders.",
   "Squeeze for 1 second at the top, then lower slowly. No dumbbell on your hips this week."]); };
var CALF = function(sets){ return rex("calf-raise","Standing Calf Raises","Calves","2 sets × "+sets+" reps",
  ["Stand near a wall and rest only your fingertips on it for balance.",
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
      {id:"rest", text:"Complete physical rest. Light walking only.", hint:"Nothing to train today. Let your body heal."},
      {id:"water", text:"Hydration: 3-3.5 L water", hint:"Keep sipping through the day."},
      {id:"targets", text:"Hit your protein target", hint:"110-130 g protein from home food."},
      {id:"check", text:"Readiness check: nothing hurts during easy movement?", hint:"If yes, open your page and leave recovery mode. Your normal plan comes back exactly as it was."}
    ]},
  mon: rday("mon","Recovery · Easy Legs & Walk","No cycling, no gripping, nothing face-down · easy effort",[
    WALK20(), SQUAT(10), BRIDGE(12), CALF(15)
  ]),
  tue: rday("tue","Recovery · Legs & Core, Easy","No cycling today · no gripping · easy effort",[
    WALK25(), SQUAT(10), DEADBUG(6)
  ]),
  wed: rday("wed","Recovery · Core, No Gripping","No pulling, no gripping · nothing face-down",[
    WALK25(), DEADBUG(8), LEGLOWER(10), HOLLOW(30),
    rex("shoulder-mobility","Gentle Shoulder Rolls & Arm Circles","Shoulders","2 sets × 10 each way",
      ["Stand tall and roll your shoulders slowly backwards 10 times, then forwards 10 times.",
       "Next make small circles with both arms, 10 each way, then bigger circles.",
       "No weights and nothing that pulls on a healing area. Stop if anything stings."])
  ]),
  thu: rday("thu","Recovery · Legs & Glutes","Bodyweight only · no dumbbells this week",[
    SQUAT(12), BRIDGE(12),
    rex("step-ups","Step-Ups on a Low Step","Thighs & balance","2 sets × 8 per leg",
      ["Use a low, stable step, like the bottom stair.",
       "Put the whole foot of one leg on the step and push up through that leg until you are standing tall.",
       "Step down slowly over 3 seconds. Rest your fingertips on a wall for balance only if you need it."]),
    rex("wall-sit","Wall Sit","Thighs","2 sets × 20-30 sec",
      ["Stand with your back flat against a wall and walk your feet out about a step and a half.",
       "Slide down until your knees are bent about halfway, like sitting on an invisible chair.",
       "Hold and breathe normally, then slide back up to rest."], 30),
    rex("sl-calf","Single-Leg Calf Raises","Calves","2 sets × 10 per leg",
      ["Stand near a wall with your fingertips on it for balance only.",
       "Lift one foot off the floor, rise high on the other foot, pause 1 second, then lower slowly.",
       "Swap legs. No dumbbell this week."])
  ]),
  fri: rday("fri","Recovery · Core & Easy Walk","No ride today · no hands on the floor",[
    WALK25(), DEADBUG(10), LEGLOWER(10), HOLLOW(30),
    rex("neck-turns","Gentle Neck Turns (No Hand Pressure)","Neck","2 sets × 5 slow turns each way",
      ["Sit or stand tall and look straight ahead.",
       "Turn your head slowly to the right until you feel a gentle stretch, hold 3 seconds, then come back to the middle.",
       "Repeat to the left. Do not press on your forehead or head with your hand."])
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

/* ---------------- 2027 JANUARY CHALLENGE ----------------
   Built from the ten-item list he sent on 27 Dec 2026. The five training days
   keep his own Athletic Density movements as the home version, with a gym
   version beside each one, so "gym 5x a week" is true whether he trains at
   home or joins a gym. The two cycling days become two runs. The Athletic
   Density plan is not deleted: it is still there behind the plan switch. */

var CHALLENGE_START = "2027-01-01";
var CHALLENGE_TITLE = "2027 January Challenge";

var CHALLENGE_RULES = [
  "Water only", "No junk food", "7-8 hours of sleep", "Gym 5x a week", "Run 2x a week",
  "10K steps daily", "No phone during meals", "60 minutes outdoors daily",
  "Practice gratitude daily", "Track 2 daily wins"
];

var CHALLENGE_HABITS = [
  {id:"c1", text:"Water only - no sugary drinks"},
  {id:"c2", text:"No junk food"},
  {id:"c3", text:"7-8 hours of sleep"},
  {id:"c4", text:"10,000 steps"},
  {id:"c5", text:"No phone during meals"},
  {id:"c6", text:"60 minutes outdoors"},
  {id:"c7", text:"Practiced gratitude"},
  {id:"c8", text:"Tracked 2 daily wins"}
];

var CHALLENGE_WEEKLY = [
  {id:"gym", text:"Gym", target:5},
  {id:"run", text:"Run", target:2}
];

var CHALLENGE_NOTES = [
  {t:"The week", d:"Five training sessions, two runs, one rest day. Sunday is the rest day and it is not optional."},
  {t:"Gym or home", d:"Every session has a home version and a gym version. Switch with the Home gear / Gym toggle; nothing else changes."},
  {t:"Runs", d:"Both runs are easy to moderate - you should be able to talk in short sentences. Walk a minute whenever you need to."},
  {t:"Steps", d:"10,000 steps a day is separate from the session. College walking counts toward it."},
  {t:"Rep range", d:"Stay in the 5-8 rep zone on the main strength moves, lower over 3 seconds, rest 90 seconds between sets."},
  {t:"Effort cap", d:"Stop 1-2 reps short of sloppy form failure."},
  {t:"Dumbbell safety", d:"At home keep loads moderate, about 5-8 kg per hand, so the PVC bars and threads do not flex. Check the spin-lock collars before every set."},
  {t:"Football", d:"A confirmed 5v5, 6v6 or 7v7 match still replaces that day's session and continues the schedule the next day. It does not count toward the five sessions or the two runs."},
  {t:"If something hurts", d:"Turn recovery mode on from your page. Nothing here is deleted; the week comes back when you turn it off."}
];

function cx(id,name,muscle,dose,steps,timer){
  var e = ex(id,name,muscle,dose,steps,[]);
  if(timer) e.timer = timer;
  return e;
}

var RUN_STEPS = [
  "Walk 5 minutes to warm up, run at an easy pace, then walk 5 minutes to cool down.",
  "Easy means you could still talk in short sentences. Gasping means slow down, or walk for a minute.",
  "Before college: leave 20 minutes for the walk back and a shower."
];

var CHALLENGE = {
  sun:{ name:"Sunday", title:"Rest, Steps & Reset", sub:"No training · 10K steps · 60 minutes outdoors", type:"rest", kind:"rest",
    items:[
      {id:"rest", text:"No training today. Let the week settle.", hint:"Rest is part of the plan, not a gap in it."},
      {id:"steps", text:"10,000 steps", hint:"A long walk counts. Morning or evening, whichever is cooler."},
      {id:"outdoors", text:"60 minutes outdoors", hint:"Walk, sit outside, or an easy cycle. Phone in your pocket for at least part of it."},
      {id:"weigh", text:"Morning weight, once a week", hint:"Log it on Progress. Same time, after waking, before eating."}
    ]},
  mon:{ name:"Monday", title:"Session 1 · Upper Push", sub:"Chest, shoulders, triceps · 5 moves", type:"workout", kind:"gym", main:"m-pike",
    equip:[
      cx("m-pike","Pike Push-Ups (Feet Elevated)","Shoulders","4 sets × 6-8 reps",
        ["Feet on a sturdy bed or chair, hands on the floor, hips high so your body makes an upside-down V.",
         "Lower your head toward the floor over 3 seconds, pause, then push up crisply."]),
      cx("m-press","Dumbbell Floor Press","Chest & arms","4 sets × 6-8 reps (~6-8 kg per hand)",
        ["Lie on your back on a mat or folded towel, a dumbbell in each hand, upper arms at 45 degrees on the floor.",
         "Lower for 3 seconds until your elbows touch, pause 1 second, then press up."]),
      cx("m-diamond","Diamond Push-Ups","Triceps","3 sets × 8-10 reps",
        ["Hands close together under your chest, thumbs and index fingers making a diamond.",
         "Lower slowly with your elbows tucked. Drop to your knees before your form breaks."]),
      cx("m-lateral","Strict DB Lateral Raises","Shoulders","3 sets × 10-12 reps (~5-6 kg per hand)",
        ["Stand tall, raise your arms out to the sides to shoulder height with no swinging, and lower slowly.",
         "After the last set, press the back of your hand into a wall for 15 seconds per arm."]),
      cx("m-finish","Optional: Neck Isometrics + Finger Flashes","Neck & grip","Neck 2 × 15 sec per side · Fingers 3 × 60 reps",
        ["Press your palm against your forehead, then the back of your head, then each side, with no movement, 15 seconds each at about 60% effort. Never jerk.",
         "Finger flashes: tight fist, snap the fingers wide open, repeat fast for 60 reps."])
    ],
    body:[
      cx("m-pike","Pike Push-Ups","Shoulders","4 sets × 6-8 reps",
        ["Hands on the floor, hips high in an upside-down V, feet on the floor or on a chair.",
         "Lower your head toward the floor over 3 seconds, pause, then push up."]),
      cx("m-press","Decline Push-Ups","Chest & arms","4 sets × 6-8 reps",
        ["Feet on a bed or chair, hands on the floor, body straight. Lower for 3 seconds, pause, push up."]),
      cx("m-diamond","Diamond Push-Ups","Triceps","3 sets × 8-10 reps",
        ["Hands close together under your chest. Lower slowly with elbows tucked."]),
      cx("m-lateral","Wall Isometric Lateral Hold","Shoulders","3 sets × 15 sec per arm",
        ["Stand side-on to a wall and press the back of your hand into it as if raising your arm. Hold steady."])
    ],
    gym:[
      cx("m-pike","Overhead Press (barbell or dumbbells)","Shoulders","4 sets × 6-8 reps",
        ["Stand tall, bar or dumbbells at shoulder height, brace your stomach.",
         "Press overhead without leaning back, lower over 3 seconds to your shoulders."]),
      cx("m-press","Bench Press","Chest & arms","4 sets × 6-8 reps",
        ["Feet flat, shoulder blades pulled back, bar to mid-chest.",
         "Lower over 3 seconds, touch lightly, press up."]),
      cx("m-diamond","Cable Triceps Pushdown","Triceps","3 sets × 8-12 reps",
        ["Elbows pinned to your sides, push the handle down until your arms are straight, let it come back slowly."]),
      cx("m-lateral","Dumbbell Lateral Raise","Shoulders","3 sets × 12-15 reps",
        ["Light dumbbells, raise to shoulder height with no swinging, lower over 3 seconds."]),
      cx("m-finish","Optional: Neck Isometrics + Finger Flashes","Neck & grip","Neck 2 × 15 sec per side · Fingers 3 × 60 reps",
        ["Same as the home version. Neck pressure at about 60% effort, never a jerk.",
         "Finger flashes: tight fist, snap wide open, 60 fast reps."])
    ]
  },
  tue:{ name:"Tuesday", title:"Run 1 · Easy 25-30 min", sub:"Before college · easy pace", type:"workout", kind:"run", main:"run",
    equip:[
      cx("run","Run 1 - 25-30 min easy","Run","25-30 min at a pace you can talk through", RUN_STEPS, 1800),
      cx("t-stretch","Hip, calf and ankle stretch","Stretch","5 min after the run",
        ["Standing calf stretch 30 seconds each leg, then a hip flexor stretch 30 seconds each side.",
         "Keep every stretch gentle. You are loosening up, not forcing anything."])
    ]
  },
  wed:{ name:"Wednesday", title:"Session 2 · Upper Pull + Arms", sub:"Back, biceps, forearms · 5 moves", type:"workout", kind:"gym", main:"w-pullup",
    equip:[
      cx("w-widow","Back Widows (warm-up)","Upper back & posture","2 sets × 12 reps",
        ["Lie face down, arms bent at your sides like a goalpost. Lift your chest slightly and squeeze your shoulder blades for 2 seconds.",
         "Slide your arms back toward your hips, then return."]),
      cx("w-pullup","Strict Pull-Ups (or slow 4s negatives)","Upper back & V-taper","4 sets × 5-8 reps",
        ["Grip the doorway bar slightly wider than shoulders. Pull your chest up with no kicking, lower for a slow count.",
         "If full reps are too heavy, jump up and lower yourself over 4 seconds."]),
      cx("w-row","One-Arm DB Row","Mid-back","4 sets × 6-8 reps per arm (~7-8 kg)",
        ["One knee and one hand on your bed or a sturdy chair so your back is flat.",
         "Pull the dumbbell to your hip, squeeze your back, lower over 3 seconds."]),
      cx("w-curl","Light Extender Bar Curls or Self-Resisted Curls","Biceps","3 sets × 6-8 strict reps",
        ["Elbows pinned at your sides, no swinging, slow 3-second lowering. Use the foam extender bar with light weight only.",
         "Or curl one hand against the resistance of the other."]),
      cx("w-wrist","Self-Resisted Wrist Curls & Extensions","Forearms","3 sets × 12 reps each way",
        ["Rest your forearm on your thigh, palm up, and curl your wrist up while the other hand pushes down.",
         "Flip the palm down for extensions. Moderate pressure only."])
    ],
    body:[
      cx("w-widow","Back Widows (warm-up)","Upper back & posture","2 sets × 12 reps",
        ["Face down, arms like a goalpost, lift your chest slightly, squeeze your shoulder blades for 2 seconds."]),
      cx("w-pullup","Strict Pull-Ups (or slow 4s negatives)","Upper back & V-taper","4 sets × 5-8 reps",
        ["Full dead hang start. Chest to the bar with no kicking, lower slowly."]),
      cx("w-row","Under-Table Rows","Mid-back","4 sets × 6-8 reps",
        ["Lie under a sturdy table, grip the edge, pull your chest up to it, lower over 3 seconds."]),
      cx("w-curl","Self-Resisted Curls","Biceps","3 sets × 6-8 strict reps",
        ["Curl one hand up while the other pushes down against it. Slow 3-second lowering."]),
      cx("w-wrist","Self-Resisted Wrist Curls & Extensions","Forearms","3 sets × 12 reps each way",
        ["Forearm on your thigh, the other hand resists the moving hand."])
    ],
    gym:[
      cx("w-widow","Face Pull (warm-up)","Upper back & posture","2 sets × 15 reps",
        ["Cable at face height, pull the rope toward your forehead, elbows high, squeeze the shoulder blades."]),
      cx("w-pullup","Lat Pulldown","Upper back & V-taper","4 sets × 6-8 reps",
        ["Grip slightly wider than shoulders, pull the bar to your upper chest, no leaning back, let it rise slowly.",
         "Swap for pull-ups on the bar if you would rather do the real thing."]),
      cx("w-row","Seated Cable Row","Mid-back","4 sets × 6-8 reps",
        ["Chest up, pull the handle to your stomach, squeeze for a second, return over 3 seconds."]),
      cx("w-curl","Barbell or Dumbbell Curl","Biceps","3 sets × 8-10 reps",
        ["Elbows at your sides, no swinging, lower over 3 seconds."]),
      cx("w-wrist","Wrist Curls with a light bar","Forearms","3 sets × 12 reps each way",
        ["Forearms on your thighs, light weight only. Stop if the wrist feels sharp."])
    ]
  },
  thu:{ name:"Thursday", title:"Session 3 · Legs & Posterior Chain", sub:"Thighs, glutes, calves, core · 4 moves", type:"workout", kind:"gym", main:"t-bulgarian",
    equip:[
      cx("t-bulgarian","Bulgarian Split Squats","Thighs & glutes","3 sets × 6-8 reps per leg",
        ["Back foot on a bed or chair behind you, front heel flat.",
         "Lower your back knee toward the floor over 3 seconds, then push up through the front heel."]),
      cx("t-bridge","Single-Leg Glute Bridge / Hip Thrust","Glutes","3 sets × 8-10 reps per leg",
        ["Lie on your back, one foot flat, the other leg straight. Drive your hips up and squeeze at the top.",
         "Lower slowly. Rest a dumbbell on your hips when it gets easy."]),
      cx("t-calf","Single-Leg Calf Raises","Calves","3 sets × 12 reps per leg (~6-8 kg DB)",
        ["Hold one dumbbell, rise high on one foot, pause 2 seconds at the top, lower slowly."]),
      cx("t-hollow","Hollow Body Hold","Core","3 sets × 45 sec",
        ["Press your lower back into the floor, lift your shoulders and straight legs a few inches, and hold.",
         "Bend your knees to make it easier."], 45)
    ],
    body:[
      cx("t-bulgarian","Bulgarian Split Squats (bodyweight)","Thighs & glutes","3 sets × 6-8 reps per leg",
        ["Back foot on a bed or chair. Lower over 3 seconds, push up through the front heel."]),
      cx("t-bridge","Single-Leg Glute Bridge","Glutes","3 sets × 8-10 reps per leg",
        ["One foot flat, other leg straight. Drive your hips up, squeeze, lower slowly."]),
      cx("t-calf","Single-Leg Calf Raises","Calves","3 sets × 12 reps per leg",
        ["Rise high on one foot, pause 2 seconds, lower slowly."]),
      cx("t-hollow","Hollow Body Hold","Core","3 sets × 45 sec",
        ["Lower back pressed into the floor, shoulders and straight legs a few inches up. Hold."], 45)
    ],
    gym:[
      cx("t-bulgarian","Back Squat or Goblet Squat","Thighs & glutes","4 sets × 6-8 reps",
        ["Bar on your upper back or a dumbbell at your chest, feet shoulder width.",
         "Sit down between your hips, keep your chest up, stand up without letting your knees cave."]),
      cx("t-bridge","Romanian Deadlift","Hips & hamstrings","4 sets × 6-8 reps",
        ["Bar or dumbbells in front of your thighs, knees softly bent.",
         "Push your hips back and lower until you feel the hamstrings stretch, then stand tall. Back stays flat."]),
      cx("t-calf","Seated or Standing Calf Raise","Calves","3 sets × 12-15 reps",
        ["Full stretch at the bottom, pause 2 seconds at the top, lower slowly."]),
      cx("t-hollow","Hollow Body Hold or Cable Crunch","Core","3 sets × 45 sec / 12 reps",
        ["Hollow hold on the floor, or kneel at the cable and crunch down with your stomach, not your arms."], 45)
    ]
  },
  fri:{ name:"Friday", title:"Run 2 + Session 4 · Upper & Core", sub:"Run first, then a short upper block · 25-30 min", type:"workout", kind:"run+gym", main:"f-archer",
    equip:[
      cx("run","Run 2 - 30-35 min with 4 faster efforts","Run","30-35 min", [
        "Walk 5 minutes, then run easy for 10 minutes.",
        "Then 4 times: 3 minutes a bit faster than easy, 2 minutes easy. Then run easy to the end and walk 5 minutes.",
        "Faster means you are breathing hard but still in control. Not a sprint."], 2100),
      cx("f-archer","Archer Push-Ups","Chest & shoulders","3 sets × 6-8 reps per side",
        ["Hands wide. Lower toward one hand while the other arm stays long and straight, push up, then switch sides.",
         "Too hard? Do feet-elevated push-ups instead."]),
      cx("f-row","One-Arm DB Row","Mid-back","3 sets × 8-10 reps per arm",
        ["Pull the dumbbell to your hip, squeeze your back, lower over 3 seconds."]),
      cx("f-taps","Plank with Shoulder Taps","Core","3 sets × 20 slow taps",
        ["Push-up position, feet a little wide, body in a straight line.",
         "Tap the opposite shoulder without letting your hips rock."]),
      cx("f-hollow","Hollow Body Hold","Core","3 sets × 30 sec",
        ["Lower back pressed into the floor, shoulders and legs a few inches up. Breathe."], 30)
    ],
    body:[
      cx("run","Run 2 - 30-35 min with 4 faster efforts","Run","30-35 min", [
        "Walk 5 minutes, run easy for 10 minutes.",
        "Then 4 times: 3 minutes a bit faster than easy, 2 minutes easy. Then easy to the end and walk 5 minutes."], 2100),
      cx("f-archer","Archer Push-Ups","Chest & shoulders","3 sets × 6-8 reps per side",
        ["Hands wide, lower toward one hand with the other arm straight, push up and switch."]),
      cx("f-row","Under-Table Rows","Mid-back","3 sets × 8-10 reps",
        ["Lie under a sturdy table, pull your chest to the edge, lower over 3 seconds."]),
      cx("f-taps","Plank with Shoulder Taps","Core","3 sets × 20 slow taps",
        ["Tap the opposite shoulder without rocking your hips."]),
      cx("f-hollow","Hollow Body Hold","Core","3 sets × 30 sec",
        ["Lower back pressed into the floor, shoulders and legs a few inches up."], 30)
    ],
    gym:[
      cx("run","Run 2 - 30-35 min with 4 faster efforts","Run","30-35 min", [
        "Walk 5 minutes, run easy for 10 minutes.",
        "Then 4 times: 3 minutes a bit faster than easy, 2 minutes easy. Then easy to the end and walk 5 minutes.",
        "Treadmill is fine if it is dark or raining."], 2100),
      cx("f-archer","Incline Dumbbell Press","Chest & shoulders","3 sets × 8-10 reps",
        ["Bench at a low incline, dumbbells at chest height, press up, lower over 3 seconds."]),
      cx("f-row","Seated Cable Row","Mid-back","3 sets × 8-10 reps",
        ["Chest up, pull to your stomach, squeeze a second, return slowly."]),
      cx("f-taps","Cable Crunch or Hanging Knee Raise","Core","3 sets × 12 reps",
        ["Crunch down with your stomach, not your arms. Or hang and bring your knees to your chest without swinging."])
    ]
  },
  sat:{ name:"Saturday", title:"Session 5 · Full-Body Density & Grip", sub:"Pull, push, legs, grip · 4 moves", type:"workout", kind:"gym", main:"s-pullup",
    equip:[
      cx("s-pullup","Strict Pull-Ups or Chin-Ups","Back & arms","4 sets × 5-8 reps (dead hang start)",
        ["Start from a full dead hang. Pull your chest to the bar with no kicking, lower over 3 seconds."]),
      cx("s-archer","Archer Push-Ups (or Feet-Elevated Push-Ups)","Chest & shoulders","3 sets × 6-8 reps per side",
        ["Hands wide, lower toward one hand while the other arm stays straight, push up and switch."]),
      cx("s-rdl","Single-Leg RDL or Split Squat","Legs & balance","3 sets × 6-8 per leg (1 DB, ~6-8 kg)",
        ["Hold one dumbbell, hinge forward on one leg with a flat back, other leg reaching back, then stand tall.",
         "Or do a split squat holding the dumbbell."]),
      cx("s-grip","Dead Hang or Farmer's Carry","Grip & forearms","3 sets × 30-45 sec",
        ["Hang from the bar with straight arms, or walk holding a moderate dumbbell in each hand with tall posture.",
         "Keep the loads PVC-safe."], 45)
    ],
    body:[
      cx("s-pullup","Strict Pull-Ups or Chin-Ups","Back & arms","4 sets × 5-8 reps (dead hang start)",
        ["Full dead hang start. Chest to the bar, lower over 3 seconds."]),
      cx("s-archer","Archer Push-Ups","Chest & shoulders","3 sets × 6-8 reps per side",
        ["Hands wide, lower toward one hand, push up and switch."]),
      cx("s-rdl","Split Squat (bodyweight)","Legs","3 sets × 6-8 per leg",
        ["Step one foot forward, lower your back knee toward the floor, push through the front heel."]),
      cx("s-grip","Dead Hang","Grip & forearms","3 sets × 30-45 sec",
        ["Hang from the bar with straight arms and a tight core."], 45)
    ],
    gym:[
      cx("s-pullup","Pull-Ups or Lat Pulldown","Back & arms","4 sets × 5-8 reps",
        ["Real pull-ups if you can, otherwise the pulldown with a slow 3-second return."]),
      cx("s-archer","Incline Press or Dips","Chest & shoulders","3 sets × 6-8 reps",
        ["Dips: lower until your upper arms are level with the floor, press up. Incline press if dips bother your shoulders."]),
      cx("s-rdl","Trap-Bar or Dumbbell Deadlift","Legs & posterior chain","3 sets × 6-8 reps",
        ["Flat back, bar close to your legs, stand up by pushing the floor away. Lower under control."]),
      cx("s-grip","Farmer's Carry","Grip & forearms","3 sets × 30-45 sec",
        ["Heavy dumbbells in each hand, walk tall, no leaning. Set them down gently."], 45)
    ]
  }
};

/* Which plan is in force. Recovery mode always wins. */
/* The 2027 week is the built-in routine itself, not a separate plan to switch to.
   A routine he builds himself still wins, because that is his own work. */
function challengeOn(S){
  return !(S && S.routine && S.routine.days);
}
function planName(S){
  if(S && S.routine && S.routine.days) return "Your own routine";
  if(recoveryOn(S)) return CHALLENGE_TITLE+" · recovery version";
  return CHALLENGE_TITLE;
}
/* Recovery mode does not swap the plan out any more: it puts the easy version of
   each day inside the same week, so the routine he sees is still the 2027 one. */
function recoveryPlan(){
  var out = {};
  DAYS.forEach(function(k){
    var c = CHALLENGE[k], r = RECOVERY[k] || {};
    out[k] = {
      name: c.name,
      title: c.title,
      sub: "Recovery version · easy effort, nothing that uses the hand",
      type: c.type === "rest" ? "rest" : "workout",
      kind: c.kind,
      main: c.main,
      recovery: true,
      items: r.items || c.items,
      equip: r.equip,
      body: r.body
    };
  });
  return out;
}
function habitsFor(S){ return challengeOn(S) ? CHALLENGE_HABITS : HABITS; }
function dayList(S,d){
  if(!d) return [];
  if(S && S.place === "gym" && d.gym) return d.gym;
  if(S && S.equipment === false) return d.body || d.equip || [];
  return d.equip || d.body || [];
}

/* gym / run sessions done in a given week, from the ticks themselves */
function sessionCounts(S, wk){
  wk = wk || weekKey();
  var out = {gym:0, run:0};
  DAYS.forEach(function(k){
    var d = CHALLENGE[k]; if(!d || !d.kind) return;
    var ticked = function(id){ return !!(S.ticks && S.ticks[wk+"|"+k+"|"+id]); };
    /* A football match replaces that day's session, but it is not one of the five
       gym sessions or the two runs, so it does not move these counters. */
    if(d.kind.indexOf("gym") >= 0 && ticked(d.main)) out.gym++;
    if(d.kind.indexOf("run") >= 0 && ticked("run")) out.run++;
  });
  return out;
}

/* ---------------- EXERCISE RECORDS ----------------
   Every tick gets a dated record, so the app can show what was done and when.
   Ticks from before this existed are rebuilt from their week and day. */

function weekMonday(wk){
  var m = /^(\d{4})-W(\d{2})$/.exec(wk || "");
  if(!m) return null;
  var y = +m[1], w = +m[2];
  var jan4 = new Date(Date.UTC(y, 0, 4));
  var dn = (jan4.getUTCDay() + 6) % 7;
  return new Date(jan4.getTime() - dn*86400000 + (w-1)*7*86400000);
}
function dateOfDayInWeek(wk, dayKey){
  var mon = weekMonday(wk); if(!mon) return null;
  var idx = (DAYS.indexOf(dayKey) + 6) % 7;
  var d = new Date(mon.getTime() + idx*86400000);
  return d.getUTCFullYear()+"-"+pad(d.getUTCMonth()+1)+"-"+pad(d.getUTCDate());
}
function exNameIndex(){
  var idx = {};
  [BUILTIN, RECOVERY, CHALLENGE].forEach(function(plan){
    for(var k in plan){
      var d = plan[k];
      (d.equip || []).concat(d.body || []).concat(d.gym || []).concat(d.items || []).forEach(function(e){
        if(e && e.id && e.name && !idx[e.id]) idx[e.id] = {n:e.name, s:d.title || ""};
        if(e && e.id && e.text && !idx[e.id]) idx[e.id] = {n:e.text, s:d.title || ""};
      });
    }
  });
  return idx;
}
function logSet(S, dayKey, exId, on, name, sess){
  if(!S.log) S.log = [];
  var id = dayKey+"|"+exId;
  for(var i=S.log.length-1; i>=0; i--){ if(S.log[i].id === id) S.log.splice(i,1); }
  if(on){
    S.log.push({id:id, k:dayKey, e:exId, n:name || exId, s:sess || "", d:todayStr(), w:weekKey(), t:Date.now()});
    S.log.sort(function(a,b){ return b.t - a.t; });
    if(S.log.length > 800) S.log = S.log.slice(0,800);
  }
}
/* A football match is a dated record too, so it can be looked up later. */
function logFootball(S, dayKey, on){
  if(!S.log) S.log = [];
  var d = todayStr(), id = "fb|"+d;
  for(var i=S.log.length-1; i>=0; i--){ if(S.log[i].id === id) S.log.splice(i,1); }
  if(on) S.log.push({id:id, k:dayKey, e:"football", n:"Football match", s:"Match day", d:d, w:weekKey(), t:Date.now(), fb:true});
  S.log.sort(function(a,b){ return (b.t||0) - (a.t||0); });
  if(S.log.length > 800) S.log = S.log.slice(0,800);
}
function footballLog(S){
  return (S && S.log ? S.log : []).filter(function(r){ return r.e === "football"; });
}
/* Older football markers get their dated record once, separately from the
   exercise seeding, so a device that seeded before matches were logged still
   ends up with them. */
function seedFootball(S){
  if(S.fbSeeded) return false;
  S.fbSeeded = true;
  if(!S.log) S.log = [];
  var have = {};
  S.log.forEach(function(r){ have[r.id] = 1; });
  Object.keys(S.football || {}).forEach(function(key){
    if(!S.football[key]) return;
    var p = key.split("|"); if(p.length < 2) return;
    var date = dateOfDayInWeek(p[0], p[1]); if(!date) return;
    var id = "fb|"+date;
    if(have[id]) return;
    S.log.push({id:id, k:p[1], e:"football", n:"Football match", s:"Match day", d:date, w:p[0], t:Date.parse(date+"T12:00:00"), seeded:true});
  });
  S.log.sort(function(a,b){ return (b.t||0) - (a.t||0); });
  return true;
}
function seedLog(S){
  if(S.logSeeded) return false;
  S.logSeeded = true;
  if(!S.log) S.log = [];
  var have = {};
  S.log.forEach(function(r){ have[r.id] = 1; });
  var idx = exNameIndex();
  Object.keys(S.ticks || {}).forEach(function(key){
    if(!S.ticks[key]) return;
    var p = key.split("|"); if(p.length < 3) return;
    var id = p[1]+"|"+p[2];
    if(have[id]) return;
    var date = dateOfDayInWeek(p[0], p[1]);
    if(!date) return;
    var ts = Date.parse(date+"T12:00:00");
    var hit = idx[p[2]];
    S.log.push({id:id, k:p[1], e:p[2], n:(hit && hit.n) || p[2], s:(hit && hit.s) || "", d:date, w:p[0], t:ts, seeded:true});
  });
  Object.keys(S.football || {}).forEach(function(key){
    if(!S.football[key]) return;
    var p = key.split("|"); if(p.length < 2) return;
    var date = dateOfDayInWeek(p[0], p[1]); if(!date) return;
    var id = "fb|"+date;
    if(have[id]) return;
    S.log.push({id:id, k:p[1], e:"football", n:"Football match", s:"Match day", d:date, w:p[0], t:Date.parse(date+"T12:00:00"), seeded:true});
  });
  S.log.sort(function(a,b){ return b.t - a.t; });
  return true;
}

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

try{ (function(){ var S0 = load(); var a = seedLog(S0), b = seedFootball(S0); if(a || b) save(S0); })(); }catch(e){}
window.FT = {
  load:load, save:save, DAYS:DAYS, DAY_SHORT:DAY_SHORT,
  todayStr:todayStr, todayDayKey:todayDayKey, dayKeyOf:dayKeyOf, weekKey:weekKey,
  fmtDur:fmtDur, fmtClock:fmtClock, niceDate:niceDate,
  PLAN:planFor(load()), BUILTIN:BUILTIN, planFor:planFor, routineDraft:routineDraft, newId:newId, ORDER:ORDER, FULL_NAME:FULL_NAME, fmtTimer:fmtTimer, doseText:doseText, NOTES:NOTES, HABITS:HABITS, MEALS:MEALS,
  PROTEIN_SOURCES:PROTEIN_SOURCES, PHASES:PHASES, SKIP:SKIP,
  RECOVERY:RECOVERY, RECOVERY_NOTES:RECOVERY_NOTES, recoveryOn:recoveryOn,
  CHALLENGE:CHALLENGE, CHALLENGE_HABITS:CHALLENGE_HABITS, CHALLENGE_WEEKLY:CHALLENGE_WEEKLY,
  CHALLENGE_RULES:CHALLENGE_RULES, CHALLENGE_NOTES:CHALLENGE_NOTES, CHALLENGE_START:CHALLENGE_START, CHALLENGE_TITLE:CHALLENGE_TITLE,
  challengeOn:challengeOn, planName:planName, habitsFor:habitsFor, dayList:dayList, sessionCounts:sessionCounts, recoveryPlan:recoveryPlan,
  logSet:logSet, seedLog:seedLog, seedFootball:seedFootball, logFootball:logFootball, footballLog:footballLog, dateOfDayInWeek:dateOfDayInWeek, weekMonday:weekMonday,
  nav:nav, esc:esc
};
})();


;if("serviceWorker" in navigator){window.addEventListener("load",function(){navigator.serviceWorker.register("sw.js").catch(function(){});});}
