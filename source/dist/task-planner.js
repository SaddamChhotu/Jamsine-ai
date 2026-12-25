'use strict';
// Shared by the local chat commands, Computer Manager and the offline dialog.
// No IO and no execution of request text. A list match is never a file check.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JasminePlan = api;
})(globalThis, () => {
  const digits = s => s.replace(/[०-९]/g, c => String(c.charCodeAt(0)-2406));
  const key = s => s.trim().normalize('NFC').toLowerCase();
  const uncertain = s => /(?:\b(?:maybe|possibly|probably|unconfirmed|uncertain|unknown|approx(?:imately)?|perhaps|shayad|lagta hai)\b|शायद|संभवतः|लगभग|अस्पष्ट|पता नहीं|अपुष्ट|\?)/i.test(s);
  const parts = s => s.split(/(?:\r?\n|[;।]|(?:^|\s)\d{1,3}[.)]\s+|[,\s]+(?:and then|then|after that|finally|phir|fir|uske baad|aur phir|फिर|उसके बाद|इसके बाद|और फिर)\s+|\s+(?:and|aur|और)\s+(?=(?:make|create|check|save|sort|write|send|verify|review|export|compare|जाँच|जांच|लिख|बना|भेज|सहेज|मिला)))/iu)
    .map(x => x.trim().replace(/^[-*•]\s+|[,，]$/g,'').trim()).filter(Boolean);
  const countPattern = /(?:^|[^\p{L}\p{N}.,-])(\d+|दस|ten|das)\s*(?:नई\s+|new\s+)?(files?|फ़?ाइल(?:ें|ों)?|items?|rows?|entries|images?|photos?|तस्वीरें|फोटो|पंक्तियाँ)(?=$|[^\p{L}\p{M}])/iu;
  function plan(input) {
    const goal = String(input || '').trim();
    if (!goal || goal.length > 4000) throw Error('1 से 4,000 अक्षरों में काम लिखें।');
    const steps = parts(goal);
    if (!steps.length || steps.length > 100) throw Error('एक बार में 1 से 100 चरण लिखें।');
    const requests = steps.map(s => digits(s).match(countPattern)).filter(Boolean);
    const counts = requests.map(m => /^\d+$/.test(m[1]) ? Number(m[1]) : 10);
    if (counts.some(n => n<1 || n>500)) throw Error('एक बार में 1 से 500 परिणाम रखें।');
    const count = counts.length ? counts[0] : 0;
    if (counts.length>1) throw Error('अलग संख्या वाले चरणों की अलग योजना बनाएँ।');
    
    const fileGoal = requests.some(m => /^(?:file|फ़?ाइल|image|photo|तस्वीर|फोटो)/i.test(m[2]));
    const named = [...goal.matchAll(/(?:^|[\s,;:])([^\s,;:/\\]+?\.(?:pdf|docx?|xlsx?|pptx?|txt|md|csv|png|jpe?g|webp|json|zip))(?=$|[\s,;।])/gi)].map(m => m[1]);
    const names = [...new Map(named.map(s=>[key(s),s])).values()];
    const uncertainGoal = uncertain(goal);
    return {goal, steps, count, names, fileGoal, uncertainGoal};
  }

  function lines(s) {
    const source = String(s || '');
    if (source.length>50000) throw Error('सूची बहुत बड़ी है।');
    const items = source.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if (items.length>500 || items.some(x=>x.length>500)) throw Error('अधिकतम 500 पंक्तियाँ और हर पंक्ति में 500 अक्षर रखें।');
    return items;
  }

  function compare(task, expected, evidence) {
    const names = lines(expected);
    const named = names.length ? names : task.names;
    if (new Set(named.map(key)).size !== named.length) throw Error('अपेक्षित सूची में एक नाम दो बार है।');
    if (task.count && named.length>task.count) throw Error('अपेक्षित नाम लक्ष्य की संख्या से अधिक हैं।');
    const fileMode = evidence.kind === 'files';
    const list = evidence.items || [];
    if (list.length > 500) throw Error('500 से अधिक परिणाम न चुनें।');
    const known = new Map(), ambiguous = new Set(), seen = new Set();
    for (const entry of list) {
      const name = String(entry.name || '').trim();
      if (!name || (!fileMode && uncertain(name))) continue;
      const id = key(name);
      if (fileMode && seen.has(id)) ambiguous.add(id);
      seen.add(id);
      if (!fileMode || entry.readable === true) known.set(id,name);
    }
    for (const id of ambiguous) known.delete(id);
    const targets = named.length ? named : (task.count ? [] : task.steps);
    const total = task.count || targets.length;
    const rows = targets.map(name => ({ name, hit:known.has(key(name)) && !uncertain(name) }));
    const hits = rows.filter(x=>x.hit).length;
    const matched = targets.length ? hits : Math.min(total,known.size);
    const remaining = total-matched;
    const skipped = list.length-matched;
    const complete = fileMode && targets.length===total && task.steps.length===1 && remaining===0 && !task.uncertainGoal && (!task.count || task.fileGoal);
    const summary = fileMode ? 'फ़ाइलें · '+matched+' पूरी, '+remaining+' बाकी' : matched+' सूची में मिले, '+remaining+' बाकी';
    const notes = [fileMode ? 'केवल चुनी हुई, पढ़ने योग्य और खाली न होने वाली फ़ाइलों का मिलान। सामग्री या किसने बनाया, इसकी पुष्टि नहीं हुई।' :
      'यह आपकी सूची से मिलान है। फ़ाइल बनने या तथ्य सही होने का स्वतंत्र प्रमाण नहीं है।'];
    if (skipped) notes.push('गिनती में शामिल नहीं · '+skipped+' (खाली, अतिरिक्त या दोहराए गए नाम)।');
    if (targets.length && targets.length<total) notes.push((total-targets.length)+' अपेक्षित नाम अभी नहीं दिए गए।');
    if (!targets.length) notes.push('केवल संख्या मिली है। सटीक जाँच के लिए अपेक्षित नाम दें।');
    if (task.uncertainGoal) notes.push('अनिश्चित दावा अपुष्ट है।');
    const stages = task.steps.map(step => {
      if (uncertain(step)) return 'अपुष्ट';
      if (!fileMode && known.has(key(step))) return 'सूची से मिला';
      if (task.count && countPattern.test(digits(step))) return summary;
      if (fileMode && known.has(key(step))) return 'फ़ाइल मिली';
      return 'प्रमाण बाकी';
    });
    return {matched,remaining,total,rows,summary,notes,complete,stages};
  }

  function verifyFact(claim, version) {
    const text = claim.trim();
    if (uncertain(text)) return 'अपुष्ट · अनिश्चित कथन को प्रमाण नहीं माना।';
    const m = /^(?:jasmine(?: ai)?\s+)?(?:app\s+)?(?:version|वर्ज़?न)\s*[:=]?\s*v?(\d+\.\d+\.\d+)$/i.exec(text);
    if (m && /^\d+\.\d+\.\d+$/.test(version)) {
      return (m[1]===version?'पुष्टि हुई':'मेल नहीं खाता')+' · चालू Jasmine ऐप का संस्करण '+version+' है।';
    }
    return 'अपुष्ट · इस दावे की जाँच के लिए कोई स्वतंत्र विश्वसनीय स्रोत नहीं मिला।';
  }

  function matchSource(claim, source) {
    const text = claim.trim().normalize('NFC');
    if (!text || uncertain(text) || /[\r\n]/.test(text) || source.includes('\0'))
      return 'अपुष्ट · एक स्पष्ट कथन और पढ़ने योग्य स्रोत चाहिए।';
    const rows = source.split(/\r?\n/);
    const index = rows.findIndex(line => line.trim().normalize('NFC') === text);
    return index<0 ? 'अपुष्ट · स्रोत में यह पूरी पंक्ति नहीं मिली।'
      : 'स्रोत में मिला · पंक्ति '+(index+1)+'। केवल पाठ मिला है। स्रोत की प्रामाणिकता और संदर्भ अलग से जाँचें।';
  }

  function describe(task) {
    const steps = task.steps.slice();
    if (task.count) steps.push('अपेक्षित '+task.count+' परिणामों को '+(task.fileGoal?'चुनी फ़ाइलों':'सूची')+' से मिलाएँ');
    if (steps.length === 1) steps.push('परिणाम को प्रमाण से मिलाएँ');
    return steps;
  }
  function command(prompt, version) {
    const match = /^\s*\/(plan|verify)(?:\s|$)/i.exec(prompt);
    if (!match) return null;
    const [goal, ...rest] = prompt.slice(match[0].length).split(/\r?\n---\s*(?:\r?\n|$)/);
    if (!goal.trim()) return 'उदाहरण · /plan 10 files बनाओ फिर रिपोर्ट लिखो\nजाँच के लिए + से Task Planner खोलें।';
    const task = plan(goal);
    if (match[1].toLowerCase()==='plan') {
      return ['**काम की योजना**',...describe(task).map((s,i)=>(i+1)+'. '+s),
        '', 'अभी कोई कदम नहीं चलाया गया। परिणाम जाँचने के लिए + से Task Planner खोलें।'].join('\n');
    }
    if (!rest.length) return verifyFact(goal,version);
    const result = compare(task,'',{kind:'list',items:lines(rest.join('\n')).map(name=>({name}))});
    return [result.summary,...result.rows.map(x=>(x.hit?'✓ ':'बाकी · ')+x.name),...result.notes].join('\n');
  }
  // Manual progress is local to one dialog. It grants no execution or evidence.
  function progress(task, prior, action='replan') {
    const steps=describe(task);
    let done=0;
    if (prior) {
      while (done<prior.done && done<steps.length && prior.steps[done]===steps[done]) done++;
    }
    const changed=!!prior && (prior.steps.length!==steps.length ||
      steps.some((line,i)=>line!==prior.steps[i]));
    if (changed && action!=='replan') throw Error('पहले बदली योजना देखें।');
    let paused=changed || !!prior?.paused;
    if (action==='pause') paused=true;
    else if (action==='resume') paused=false;
    else if (action==='next' && !paused && done<steps.length) done++;
    else if (action==='undo' && !paused && done>0) done--;
    else if (action!=='replan') throw Error('पहले अपनी योजना और चरण जाँचें।');
    return Object.freeze({steps:Object.freeze(steps),done,paused});
  }
  return Object.freeze({plan,describe,compare,lines,verifyFact,matchSource,uncertain,command,progress});
});
