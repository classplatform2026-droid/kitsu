import type {
  StoryGenreId,
  StoryRpgSession,
  StoryRpgStats,
  StoryRpgStepOutcome,
} from './gameTypes';

export interface StoryGenreMeta {
  id: StoryGenreId;
  titleBn: string;
  subtitleBn: string;
  defaultStoryTitle: string;
  starterStats: StoryRpgStats;
}

export const STORY_GENRES: StoryGenreMeta[] = [
  {
    id: 'mystery',
    titleBn: 'রহস্য ও ভৌতিক',
    subtitleBn: 'বৃষ্টিভেজা পুরনো জমিদার বাড়ি ও গোপন ডায়েরির খোঁজ',
    defaultStoryTitle: 'বৃষ্টিস্নাত জমিদার বাড়ির রহস্য',
    starterStats: { hp: 100, maxHp: 100, energy: 80, gold: 10, items: ['পুরনো ফ্ল্যাশলাইট'] },
  },
  {
    id: 'fantasy',
    titleBn: 'ফ্যান্টাসি ও জাদু',
    subtitleBn: 'আলো-ছায়ার অরণ্যে হারানো কিৎসুনে রত্ন উদ্ধার',
    defaultStoryTitle: 'আলো-ছায়ার অরণ্য ও কিৎসুনে রত্ন',
    starterStats: { hp: 100, maxHp: 100, energy: 90, gold: 15, items: ['নীল স্কার্ফের ঘণ্টা'] },
  },
  {
    id: 'scifi',
    titleBn: 'সাই-ফাই ও স্পেস',
    subtitleBn: 'অরবিটাল স্টেশন-৯ এ হঠাৎ অচেনা সিগন্যাল ও সময়-ধাঁধা',
    defaultStoryTitle: 'অরবিটাল স্টেশন-৯: হারানো সিগন্যাল',
    starterStats: { hp: 100, maxHp: 100, energy: 85, gold: 12, items: ['পকেট স্ক্যানার'] },
  },
  {
    id: 'slice_of_life',
    titleBn: 'রাতের আড্ডা ও কোজি',
    subtitleBn: 'বৃষ্টির সন্ধ্যায় রহস্যময় পোস্টকার্ড ও গরম চায়ের খোঁজ',
    defaultStoryTitle: 'বৃষ্টিস্নাত সন্ধ্যার হারানো পোস্টকার্ড',
    starterStats: { hp: 100, maxHp: 100, energy: 95, gold: 25, items: ['ছাতা'] },
  },
];

interface OfflineBranchNode extends StoryRpgStepOutcome {
  transitions: Record<string, string>;
}

const OFFLINE_STORIES: Record<StoryGenreId, Record<string, OfflineBranchNode>> = {
  mystery: {
    start: {
      nodeId: 'start',
      sceneTitle: 'অধ্যায় ১ · বন্ধ ফটকের সামনে',
      narrative:
        'বাইরে ঝুম বৃষ্টি পড়ছে। তুমি আর কিৎসু দাঁড়িয়ে আছো পুরনো নীলকুঠির লোহার গেটের সামনে। ভেতরে দোতলার জানালায় হঠাৎ একটা ফিকে মোমবাতির আলো জ্বলে নিভে গেল, আর গেটের নিচে পড়ে আছে একটা ভেজা চামড়ার নোটবুক।',
      kitsuAside: 'আমার কান দুটো নড়ছে—ভেতরে নিশ্চয়ই কেউ বা কোনো গোপন সংকেত অপেক্ষা করছে!',
      emotion: 'thinking',
      hpDelta: 0,
      energyDelta: 0,
      goldDelta: 0,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'ভেজা নোটবুকটা তুলে পড়া শুরু করো', hint: '+তথ্য, কম ঝুঁকি' },
        { id: 'c2', label: 'সরাসরি ফ্ল্যাশলাইট জ্বেলে সদর দরজা ঠেলে ঢুকে পড়ো', hint: 'দ্রুত অগ্রগতি, ঝুঁকি' },
        { id: 'c3', label: 'বাগানের পাশের ভাঙা জানালার দিকে উঁকি দাও', hint: 'গোপন পথ খুঁজবে' },
      ],
      transitions: { c1: 'm_notebook', c2: 'm_hallway', c3: 'm_garden' },
    },
    m_notebook: {
      nodeId: 'm_notebook',
      sceneTitle: 'অধ্যায় ২ · ঘড়ির ঘরের ইঙ্গিত',
      narrative:
        'নোটবুকের শেষ পাতায় লেখা: "তিনটে বাজলে বড় ঘড়ির নিচে রুপোর চাবি পাবে, তবে ছায়াকে ভয় পেয়ো না।" নোটবুকের ভাঁজ থেকে একটা তামার পয়সাও বেরিয়ে এল!',
      kitsuAside: 'দারুণ বুদ্ধির কাজ করেছ! প্রথম ক্লু পেয়ে গেলাম আমরা~',
      emotion: 'excited',
      hpDelta: 0,
      energyDelta: -5,
      goldDelta: 15,
      gainedItem: 'ঘড়ির সূত্র',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'হলরুমে ঢুকে সোজা বড় দেয়াল-ঘড়ির দিকে যাও', hint: 'সূত্র কাজে লাগাও' },
        { id: 'c2', label: 'সিঁড়ি দিয়ে দোতলার আলোর ঘরে ওঠো', hint: 'মোমবাতির উৎস খুঁজবে' },
        { id: 'c3', label: 'নোটবুকের পেছনের কোডটা ভালো করে ডিকোড করো', hint: '+বুদ্ধি বোনাস' },
      ],
      transitions: { c1: 'm_clock', c2: 'm_upstairs', c3: 'm_clock' },
    },
    m_hallway: {
      nodeId: 'm_hallway',
      sceneTitle: 'অধ্যায় ২ · অন্ধকার হলঘর',
      narrative:
        'ক্যাঁচকোঁচ শব্দে সদর দরজা খুলে ঢুকতেই হঠাৎ ওপর থেকে এক ঝাঁক চামচিকা উড়ে গেল! একটু ধাক্কা খেলেও হলঘরের মাঝখানে বিশাল একটা পুরনো পেন্ডুলাম ঘড়ি দেখতে পেলে।',
      kitsuAside: 'ইহ! চমকে গিয়েছিলাম! সাবধানে হাঁটো, আমি পাশে আছি~',
      emotion: 'surprised',
      hpDelta: -14,
      energyDelta: -10,
      goldDelta: 5,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'দেয়াল-ঘড়ির কাঁটা ৩টার ঘরে ঘুরিয়ে দাও', hint: 'সাহসী পরীক্ষা' },
        { id: 'c2', label: 'সিঁড়ি বেয়ে দোতলার আলোর ঘরের দিকে যাও', hint: 'রহস্যের উৎস' },
        { id: 'c3', label: 'হলঘরের টেবিলের ড্রয়ার তল্লাশি করো', hint: 'নতুন জিনিস খুঁজবে' },
      ],
      transitions: { c1: 'm_clock', c2: 'm_upstairs', c3: 'm_clock' },
    },
    m_garden: {
      nodeId: 'm_garden',
      sceneTitle: 'অধ্যায় ২ · বাগানের গোপন দরজা',
      narrative:
        'বৃষ্টির মধ্যে বাগানের লতাপাতা সরিয়ে একটা ছোট্ট কাঠের জানালা পেলে। ভেতরে লাইব্রেরির টেবিলে পড়ে আছে পুরনো রুপোর চাবি আর এক কাপ এখনও-উষ্ণ চা! কেউ যেন একটু আগেই এখানে ছিল!',
      kitsuAside: 'উষ্ণ চা! তবে কি বাড়ির আসল মালিক লুকিয়ে আছেন?',
      emotion: 'caring',
      hpDelta: 5,
      energyDelta: 5,
      goldDelta: 10,
      gainedItem: 'রুপোর চাবি',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'রুপোর চাবি নিয়ে লাইব্রেরির গোপন আলমারি খোলো', hint: 'চাবি ব্যবহার' },
        { id: 'c2', label: 'সিঁড়ি বেয়ে দোতলার দিকে পা টিপে যাও', hint: 'সতর্ক অনুসন্ধান' },
        { id: 'c3', label: 'হলঘরের বড় ঘড়ির নিচে পরীক্ষা করো', hint: 'ক্লাইম্যাক্সের দিকে' },
      ],
      transitions: { c1: 'm_vault', c2: 'm_upstairs', c3: 'm_clock' },
    },
    m_clock: {
      nodeId: 'm_clock',
      sceneTitle: 'অধ্যায় ৩ · গোপন সুড়ঙ্গের দরজা',
      narrative:
        'ঘড়ির কাঁটা ৩টায় নিতেই ঢং করে শব্দ হলো! ঘড়ির পেছনের দেয়াল সরে গিয়ে বেরিয়ে এল সিঁড়ি নামা এক গোপন সুড়ঙ্গ। নিচে হালকা নীল আলো জ্বলছে।',
      kitsuAside: 'বাহ! একদম সিনেমার মতো গোপন রাস্তা বেরিয়ে গেল~',
      emotion: 'excited',
      hpDelta: 0,
      energyDelta: -10,
      goldDelta: 20,
      gainedItem: 'রুপোর চাবি',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'ফ্ল্যাশলাইট জ্বেলে সাবধানে সুড়ঙ্গের ভেতর নামো', hint: 'চূড়ান্ত রহস্য' },
        { id: 'c2', label: 'রুপোর চাবি দিয়ে পাশে থাকা সিন্দুক আগে পরীক্ষা করো', hint: '+বোনাস স্বর্ণ' },
        { id: 'c3', label: 'আওয়াজ দিয়ে ডেকে দেখো ভেতরে কেউ আছে কি না', hint: 'ঝুঁকিপূর্ণ' },
      ],
      transitions: { c1: 'm_vault', c2: 'm_vault', c3: 'm_trap' },
    },
    m_upstairs: {
      nodeId: 'm_upstairs',
      sceneTitle: 'অধ্যায় ৩ · মোমবাতির ঘর',
      narrative:
        'দোতলার ঘরে ঢুকে দেখো একটা পুরনো গ্রামোফোন আর টেবিলে রাখা একটা খোলা ডায়েরি! মোমবাতিটা বাতাসে কাঁপছে। ডায়েরিতে জমিদার সাহেবের শেষ ইচ্ছা ও সিন্দুকের পাসওয়ার্ড লেখা আছে।',
      kitsuAside: 'রহস্যের আসল জট এখানেই খুলবে মনে হচ্ছে!',
      emotion: 'happy',
      hpDelta: 0,
      energyDelta: -8,
      goldDelta: 15,
      gainedItem: 'গোপন পাসওয়ার্ড',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'ডায়েরির নকশা ধরে নিচের গোপন সিন্দুক ঘরে যাও', hint: 'সমাধানের পথ' },
        { id: 'c2', label: 'গ্রামোফোনটা চালিয়ে দেখো কোনো মেসেজ আছে কি না', hint: '+ক্লু & গোল্ড' },
        { id: 'c3', label: 'অন্ধকার বারান্দা দিয়ে ছাদে উঠে দেখো', hint: 'অজানা ঝুঁকি' },
      ],
      transitions: { c1: 'm_vault', c2: 'm_vault', c3: 'm_trap' },
    },
    m_trap: {
      nodeId: 'm_trap',
      sceneTitle: 'অধ্যায় ৪ · পুরনো ফাঁদ!',
      narrative:
        'অসাবধানতায় পুরনো কাঠের পাটাতন ভেঙে নিচে গড়িয়ে পড়লে! সামান্য আঘাত লাগলেও কিৎসু দ্রুত তার আলো দিয়ে পথ দেখিয়ে তোমাকে টেনে তুলল এবং মূল সিন্দুক কক্ষের দরজা সামনে দেখতে পেলে।',
      kitsuAside: 'উফফ, ভয় পাইয়ে দিয়েছিলে! ঠিক আছো তো? আমি আছি পাশে~',
      emotion: 'caring',
      hpDelta: -30,
      energyDelta: -15,
      goldDelta: 5,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'দম নিয়ে সিন্দুক কক্ষের ধাঁধা-তালা খোলো', hint: 'শেষ চ্যালেঞ্জ' },
        { id: 'c2', label: 'হালকা বিশ্রাম নিয়ে তারপর কক্ষে ঢোকো', hint: '+১০ HP রিকভারি' },
      ],
      transitions: { c1: 'm_victory', c2: 'm_victory' },
    },
    m_vault: {
      nodeId: 'm_vault',
      sceneTitle: 'অধ্যায় ৪ · সিন্দুকের শেষ ধাঁধা',
      narrative:
        'ভুগর্ভস্থ কক্ষের মাঝখানে পাথরের বেদিতে রাখা জমিদার বাড়ির সিন্দুক। ওপরের ধাতব প্লেটে লেখা: "সত্যের আলোয় খুলবে দুয়ার—কোন জিনিস অন্ধকার তাড়ায় কিন্তু নিজে ছায়া তৈরি করে?"',
      kitsuAside: 'একদম শেষ ধাপ! একটু ভেবে উত্তর বেছে নাও তো~',
      emotion: 'thinking',
      hpDelta: 0,
      energyDelta: -5,
      goldDelta: 25,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'মোমবাতি / প্রদীপের শিখা বেছে তালা ঘোরাও', hint: 'বুদ্ধিদীপ্ত উত্তর' },
        { id: 'c2', label: 'রুপোর চাবি জোর করে তালার ভেতর ঢোকাও', hint: 'ঝুঁকিপূর্ণ চেষ্টা' },
      ],
      transitions: { c1: 'm_victory', c2: 'm_victory_rough' },
    },
    m_victory: {
      nodeId: 'm_victory',
      sceneTitle: 'সমাপ্তি · রহস্যের উন্মোচন!',
      narrative:
        'ক্লিক! সিন্দুক খুলে গেল! ভেতর থেকে বেরিয়ে এল প্রাচীন নীলকুঠির আসল ইতিহাস, একটা সোনার পকেট-ঘড়ি আর একটি হারানো চিঠি—যা দিয়ে গ্রামের স্কুলের জমি উদ্ধার করা সম্ভব। বাইরে তখন বৃষ্টি থেমে ভোরের আলো ফুটছে!',
      kitsuAside: 'ইয়েস! আমরা একসাথে পুরো রহস্য সমাধান করে ফেলেছি! দারুণ টিমওয়ার্ক~',
      emotion: 'excited',
      hpDelta: 10,
      energyDelta: 15,
      goldDelta: 60,
      gainedItem: 'সোনার পকেট-ঘড়ি',
      status: 'victory',
      choices: [],
      transitions: {},
    },
    m_victory_rough: {
      nodeId: 'm_victory_rough',
      sceneTitle: 'সমাপ্তি · অপ্রত্যাশিত উদ্ধার!',
      narrative:
        'তালা খুলতে গিয়ে ছোট একটা স্প্রিং-ফাঁদ আটকে হালকা আঘাত লাগলেও শেষমেশ সিন্দুক খুলে গেলে! আসল দলিল ও পকেট-ঘড়ি দুটোই এখন তোমার হাতে সুরক্ষিত।',
      kitsuAside: 'একটু ঝামেলা হয়েছিল, কিন্তু শেষ পর্যন্ত আমরাই জিতেছি!',
      emotion: 'happy',
      hpDelta: -15,
      energyDelta: 5,
      goldDelta: 45,
      gainedItem: 'নিরাপদ দলিল',
      status: 'victory',
      choices: [],
      transitions: {},
    },
  },

  fantasy: {
    start: {
      nodeId: 'start',
      sceneTitle: 'অধ্যায় ১ · নীল জোনাকির বন',
      narrative:
        'আলো-ছায়ার জাদুকরী বনের ভেতর দিয়ে হাঁটতে হাঁটতে তুমি আর কিৎসু একটা প্রাচীন পাথরের তোরণের সামনে এসে দাঁড়ালে। কিৎসুর লেজের নীল আগুন হঠাৎ উজ্জ্বল হয়ে উঠেছে—দূরে কোথাও হারানো কিৎসুনে-রত্ন ডাকছে!',
      kitsuAside: 'আমার লেজের আলো দিক দেখাচ্ছে! কোন পথ দিয়ে যাবে বলো?',
      emotion: 'excited',
      hpDelta: 0,
      energyDelta: 0,
      goldDelta: 0,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'ঝরনার ধারের আলো-ঝলমলে পথ ধরো', hint: '+এনার্জি ও শান্ত পথ' },
        { id: 'c2', label: 'প্রাচীন মন্দিরের ভাঙা সিঁড়ি দিয়ে এগোও', hint: 'দ্রুত ধনরত্ন' },
        { id: 'c3', label: 'কথা-বলা বৃদ্ধ পেঁচার কাছ থেকে পরামর্শ নাও', hint: 'গোপন জাদু' },
      ],
      transitions: { c1: 'f_stream', c2: 'f_shrine', c3: 'f_owl' },
    },
    f_stream: {
      nodeId: 'f_stream',
      sceneTitle: 'অধ্যায় ২ · রুপালি ঝরনা',
      narrative:
        'ঝরনার জলে পা ডোবাতেই ক্লান্তি সব উড়ে গেল! জলের ধারে উজ্জ্বল নীল ভেষজ পাতা পেলে, আর দূর থেকে ভেসে আসছে বাঁশির সুর।',
      kitsuAside: 'এই ঝরনার বাতাস কত মিষ্টি! পাতাটা রেখে দাও, কাজে লাগতে পারে~',
      emotion: 'caring',
      hpDelta: 10,
      energyDelta: 15,
      goldDelta: 10,
      gainedItem: 'জাদুর ভেষজ',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'বাঁশির সুর অনুসরণ করে বন-পরীর কুটিরে যাও', hint: 'সহযোগিতা ও উপহার' },
        { id: 'c2', label: 'সরাসরি ছায়া-গুহার দিকে যাত্রা করো', hint: 'সাহসী যুদ্ধ' },
      ],
      transitions: { c1: 'f_fairy', c2: 'f_guardian' },
    },
    f_shrine: {
      nodeId: 'f_shrine',
      sceneTitle: 'অধ্যায় ২ · শেয়াল-দেবতার মন্দির',
      narrative:
        'মন্দিরের বেদিতে একটা ভাঙা মূর্তি ও কিছু উজ্জ্বল রুন-পাথর! পাথরগুলো ছুঁতেই হঠাৎ পাথরের দুই প্রহরী জেগে উঠল, তবে কিৎসুর স্কার্ফের ঘণ্টার আওয়াজে তারা থেমে মাথা নোয়ালো!',
      kitsuAside: 'হিহি! আমার ঘণ্টার জাদু কিন্তু দারুণ কাজে দিল, তাই না?',
      emotion: 'happy',
      hpDelta: -5,
      energyDelta: -10,
      goldDelta: 25,
      gainedItem: 'আগুনের রুন',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'আগুনের রুন নিয়ে ছায়া-গুহার দিকে এগোও', hint: 'শক্তিশালী আক্রমণ' },
        { id: 'c2', label: 'মন্দিরের গোপন বাগানে একটু বিশ্রাম নাও', hint: '+এনার্জি' },
      ],
      transitions: { c1: 'f_guardian', c2: 'f_fairy' },
    },
    f_owl: {
      nodeId: 'f_owl',
      sceneTitle: 'অধ্যায় ২ · প্রজ্ঞাবান পেঁচার ধাঁধা',
      narrative:
        'বৃদ্ধ পেঁচা বললো: "ছায়া-রক্ষককে হারাতে হলে তার চোখে আলো ধরো, তলোয়ার নয়!" সে তোমাকে একটা ছোট্ট চাঁদের-আয়না উপহার দিল।',
      kitsuAside: 'চাঁদের আয়না! এটা ছায়া-রক্ষকের বিরুদ্ধে দারুণ কাজে দেবে!',
      emotion: 'thinking',
      hpDelta: 0,
      energyDelta: 5,
      goldDelta: 15,
      gainedItem: 'চাঁদের আয়না',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'চাঁদের আয়না হাতে ছায়া-গুহায় প্রবেশ করো', hint: 'কৌশলগত জয়' },
        { id: 'c2', label: 'ঝরনার ওপরের সেতু পেরিয়ে গুহার পেছনে যাও', hint: 'গোপন প্রবেশ' },
      ],
      transitions: { c1: 'f_guardian', c2: 'f_guardian' },
    },
    f_fairy: {
      nodeId: 'f_fairy',
      sceneTitle: 'অধ্যায় ৩ · জাদুর চায়ের আসর',
      narrative:
        'বন-পরী তোমাদের দেখে খুশি হয়ে এক কাপ তারার-আলোর চা খাওয়ালো! পুরো শরীর নতুন শক্তিতে ভরে গেল আর সে দেখিয়ে দিল রত্ন-গুহার শর্টকাট।',
      kitsuAside: 'উমম~ এমন গরম চা খেলে আর কোনো ক্লান্তিই থাকে না!',
      emotion: 'shy',
      hpDelta: 15,
      energyDelta: 20,
      goldDelta: 15,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'সম্পূর্ণ শক্তিতে ছায়া-রক্ষকের মুখোমুখি হও', hint: 'চূড়ান্ত লড়াই' },
        { id: 'c2', label: 'গুহার আলো-স্তম্ভে কিৎসুর জাদু জাগিয়ে তোলো', hint: 'ম্যাজিক কম্বো' },
      ],
      transitions: { c1: 'f_win', c2: 'f_win' },
    },
    f_guardian: {
      nodeId: 'f_guardian',
      sceneTitle: 'অধ্যায় ৩ · ছায়া-রক্ষকের মুখোমুখি!',
      narrative:
        'বিশাল গুহার ভেতর জ্বলজ্বল করছে নীল কিৎসুনে রত্ন—আর সামনে দাঁড়িয়ে আছে ধোঁয়ার তৈরি ছায়া-রক্ষক! সে গর্জন করে হাত বাড়ালো!',
      kitsuAside: 'ভয় পেয়ো না! আমি আর তুমি মিলে একসাথে জাদু ছুঁড়বো!',
      emotion: 'angry',
      hpDelta: -22,
      energyDelta: -18,
      goldDelta: 20,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'কিৎসুর লেজের নীল আলো আর তোমার সংগৃহীত শক্তি এক করো', hint: 'চূড়ান্ত কম্বো!' },
        { id: 'c2', label: 'রত্নটার দিকে ঝাঁপ দিয়ে ছিনিয়ে নেওয়ার চেষ্টা করো', hint: 'ঝুঁকিপূর্ণ' },
      ],
      transitions: { c1: 'f_win', c2: 'f_win_close' },
    },
    f_win: {
      nodeId: 'f_win',
      sceneTitle: 'সমাপ্তি · আলো-ছায়ার নায়ক!',
      narrative:
        'তোমাদের মিলিত আলোয় ছায়া-রক্ষক শান্ত হয়ে নীল জোনাকিতে পরিণত হলো! অরণ্যের হারানো কিৎসুনে রত্ন আবার তার আসল বেদিতে ফিরে এল, আর পুরো বন আলোয় ভেসে গেল!',
      kitsuAside: 'বাহ! আমরা পুরো জাদুর জগতকে বাঁচিয়ে দিয়েছি~ তোমাকে আমার সেরা পার্টনার ঘোষণা করলাম!',
      emotion: 'excited',
      hpDelta: 15,
      energyDelta: 20,
      goldDelta: 75,
      gainedItem: 'কিৎসুনে মুকুট',
      status: 'victory',
      choices: [],
      transitions: {},
    },
    f_win_close: {
      nodeId: 'f_win_close',
      sceneTitle: 'সমাপ্তি · রোমাঞ্চকর বিজয়!',
      narrative:
        'শেষ মুহূর্তে ছায়ার ধাক্কা খেলেও তুমি ঠিকই রত্নটি ছিনিয়ে বেদিতে বসিয়ে দিলে! আলোর ঝলকে অরণ্য জেগে উঠলো।',
      kitsuAside: 'উফফ, হৃদস্পন্দন থেমে যাচ্ছিল! কিন্তু আমরা ঠিকই জিতেছি~',
      emotion: 'happy',
      hpDelta: -10,
      energyDelta: 10,
      goldDelta: 55,
      gainedItem: 'কিৎসুনে রত্ন',
      status: 'victory',
      choices: [],
      transitions: {},
    },
  },

  scifi: {
    start: {
      nodeId: 'start',
      sceneTitle: 'অধ্যায় ১ · স্টেশন-৯ অ্যালার্ট',
      narrative:
        'মহাকাশের নিস্তব্ধতায় অরবিটাল স্টেশন-৯ এ হঠাৎ লাল অ্যালার্ট বেজে উঠল! বাইরের অজানা নীহারিকা থেকে একটা এনক্রিপ্টেড সিগন্যাল ঢুকে পড়েছে মূল কম্পিউটারে।',
      kitsuAside: 'ক্যাপ্টেন! আমার পকেট স্ক্যানারে অদ্ভুত কোয়ান্টাম তরঙ্গ ধরা পড়ছে!',
      emotion: 'thinking',
      hpDelta: 0,
      energyDelta: 0,
      goldDelta: 0,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'ল্যাবের সার্ভার কোরে গিয়ে সিগন্যাল ডিকোড করো', hint: 'সায়েন্স ও প্রযুক্তি' },
        { id: 'c2', label: 'কমান্ড ডেকের অক্সিজেন ও শিল্ড আগে পরীক্ষা করো', hint: 'নিরাপত্তা প্রথম' },
        { id: 'c3', label: 'অবজারভেশন ডোম থেকে মহাকাশের দিকে তাকিয়ে দেখো', hint: 'নতুন সূত্র' },
      ],
      transitions: { c1: 's_core', c2: 's_shield', c3: 's_dome' },
    },
    s_core: {
      nodeId: 's_core',
      sceneTitle: 'অধ্যায় ২ · কোয়ান্টাম মেসেজ',
      narrative:
        'সার্ভার রুমে ঢুকে সিগন্যাল বিশ্লেষণ করে দেখো—এটা কোনো আক্রমণ নয়, বরং বহু বছর আগে হারানো একটা গবেষণা যানের SOS বার্তা!',
      kitsuAside: 'ওহ! তার মানে কেউ মহাকাশে সাহায্য চাইছে!',
      emotion: 'surprised',
      hpDelta: 0,
      energyDelta: -10,
      goldDelta: 20,
      gainedItem: 'কোয়ান্টাম কোড',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'ট্র্যাকিং বিম চালু করে যানটিকে ডকিং বে-তে টেনে আনো', hint: 'উদ্ধার অভিযান' },
        { id: 'c2', label: 'সিস্টেম রি-বুট করে ফায়ারওয়াল শক্ত করো', hint: 'সতর্ক পথ' },
      ],
      transitions: { c1: 's_dock', c2: 's_dock' },
    },
    s_shield: {
      nodeId: 's_shield',
      sceneTitle: 'অধ্যায় ২ · শিল্ড ক্যালিব্রেশন',
      narrative:
        'তুমি দ্রুত অক্সিজেন আর শিল্ড ব্যালেন্স ঠিক করে ফেললে। পাওয়ার ক্যাপাসিটর থেকে অতিরিক্ত ২০ ইউনিট শক্তিও পাওয়া গেল!',
      kitsuAside: 'বাহ ক্যাপ্টেন! স্টেশন একদম স্থির হয়ে গেছে এখন~',
      emotion: 'happy',
      hpDelta: 5,
      energyDelta: 15,
      goldDelta: 15,
      gainedItem: 'ফিউশন সেল',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'এখন হারানো সিগন্যালের ডকিং বে-তে চলো', hint: 'মূল মিশন' },
        { id: 'c2', label: 'স্বয়ংক্রিয় ড্রোন পাঠিয়ে বাইরের অবস্থা দেখো', hint: 'নিরাপদ পদক্ষেপ' },
      ],
      transitions: { c1: 's_dock', c2: 's_dock' },
    },
    s_dome: {
      nodeId: 's_dome',
      sceneTitle: 'অধ্যায় ২ · তারার রাজ্যে অতিথি',
      narrative:
        'অবজারভেশন ডোমের কাঁচের বাইরে সোনালি ধূলিকণার মধ্যে একটা ছোট অটোনোমাস ক্যাপসুল ভেসে আছে! তার গায়ে পৃথিবীর পুরনো পতাকা!',
      kitsuAside: 'দেখো দেখো! একটা পুরনো টাইম-ক্যাপসুল মনে হচ্ছে!',
      emotion: 'excited',
      hpDelta: 0,
      energyDelta: -5,
      goldDelta: 20,
      gainedItem: 'স্টার-ম্যাপ চিপ',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'ম্যাগনেটিক আর্ম দিয়ে ক্যাপসুলটা ডকিং বে-তে আনো', hint: 'চমৎকার আবিষ্কার' },
        { id: 'c2', label: 'স্ক্যানার দিয়ে ভেতরের ডেটা দূর থেকে কপি করো', hint: 'হাই-টেক পথ' },
      ],
      transitions: { c1: 's_dock', c2: 's_dock' },
    },
    s_dock: {
      nodeId: 's_dock',
      sceneTitle: 'অধ্যায় ৩ · ডকিং বে-র চূড়ান্ত সংযোগ',
      narrative:
        'ক্যাপসুলটা স্টেশনে নিরাপদে ল্যান্ড করেছে, কিন্তু ইলেক্ট্রোম্যাগনেটিক ঢেউয়ের কারণে দরজার লক জ্যাম হয়ে গেছে! আর ৩০ সেকেন্ডের মধ্যে ডেটা সিঙ্ক না করলে মেমোরি মুছে যাবে!',
      kitsuAside: 'তাড়াতাড়ি! আমি তারগুলো ধরে রাখছি, তুমি প্যানেলে হাত দাও!',
      emotion: 'caring',
      hpDelta: -10,
      energyDelta: -15,
      goldDelta: 25,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'ম্যানুয়াল বাইপাস পিন শর্ট-সার্কিট করে ডেটা উদ্ধার করো', hint: 'উচ্চ দক্ষতা' },
        { id: 'c2', label: 'কিৎসুর স্ক্যানার দিয়ে লক ফ্রিকোয়েন্সি ম্যাচ করো', hint: 'টিমওয়ার্ক!' },
      ],
      transitions: { c1: 's_win', c2: 's_win' },
    },
    s_win: {
      nodeId: 's_win',
      sceneTitle: 'সমাপ্তি · গ্যালাক্সির নতুন অধ্যায়!',
      narrative:
        'বিপ! লক খুলে গেছে এবং পুরো ডেটা কোর নিরাপদে স্টেশনে সেভ হয়েছে—তাতে পাওয়া গেছে কাছাকাছি একটা বাসযোগ্য গ্রহের নতুন মানচিত্র! স্টেশনের সবাই করতালিতে ফেটে পড়ল।',
      kitsuAside: 'মিশন কমপ্লিট, ক্যাপ্টেন! চলো এবার স্পেস-লাউঞ্জে বসে গরম চা খাই~',
      emotion: 'excited',
      hpDelta: 10,
      energyDelta: 20,
      goldDelta: 80,
      gainedItem: 'নতুন গ্রহের মানচিত্র',
      status: 'victory',
      choices: [],
      transitions: {},
    },
  },

  slice_of_life: {
    start: {
      nodeId: 'start',
      sceneTitle: 'অধ্যায় ১ · বৃষ্টির সন্ধ্যা ও পুরনো বইয়ের দোকান',
      narrative:
        'সন্ধ্যার ঝিরঝিরে বৃষ্টিতে তুমি আর কিৎসু একটা ছোট্ট কফি-বুকশপের ছাউনির নিচে দাঁড়িয়ে আছো। হঠাৎ বইয়ের দোকানের দরজার নিচে একটি হলুদ খাম পড়ে থাকতে দেখলে—তাতে কিৎসুর মতো আঁকা ছোট্ট একটা শেয়ালের স্টিকার!',
      kitsuAside: 'আরে! এটা কি আমার জন্য? খুলে দেখবে নাকি?',
      emotion: 'shy',
      hpDelta: 0,
      energyDelta: 0,
      goldDelta: 0,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'হলুদ খামটা সাবধানে খুলে চিঠি পড়ো', hint: 'রহস্যময় পোস্টকার্ড' },
        { id: 'c2', label: 'দোকানের ভেতর গিয়ে এক কাপ গরম আদা-চা অর্ডার করো', hint: '+এনার্জি, গল্পগুজব' },
        { id: 'c3', label: 'দোকানদার দাদুকে স্টিকারটা সম্পর্কে জিজ্ঞেস করো', hint: 'স্থানীয় তথ্য' },
      ],
      transitions: { c1: 'l_letter', c2: 'l_tea', c3: 'l_shopkeeper' },
    },
    l_letter: {
      nodeId: 'l_letter',
      sceneTitle: 'অধ্যায় ২ · হারানো সুরের চিরকুট',
      narrative:
        'খামের ভেতর একটা হাতে আঁকা পোস্টকার্ড: "বৃষ্টির দিনে তিন নম্বর তাকের নীল বইয়ের ভেতর রাখা আছে আমার প্রিয় গানের রেকর্ড—সত্যিকারের বন্ধুই খুঁজে পাবে।"',
      kitsuAside: 'বাহ! কত মিষ্টি ট্রেজার হান্ট! চলো ৩ নম্বর তাক খুঁজি~',
      emotion: 'excited',
      hpDelta: 0,
      energyDelta: 5,
      goldDelta: 15,
      gainedItem: 'হলুদ পোস্টকার্ড',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'তিন নম্বর তাক থেকে নীল মলাটের বইটা খুঁজে বের করো', hint: 'গোপন সূত্র' },
        { id: 'c2', label: 'আগে জানালার পাশে বসে একটু বৃষ্টি উপভোগ করো', hint: '+১০ এনার্জি' },
      ],
      transitions: { c1: 'l_bookshelf', c2: 'l_tea' },
    },
    l_tea: {
      nodeId: 'l_tea',
      sceneTitle: 'অধ্যায় ২ · চায়ের কাপে আড্ডা',
      narrative:
        'গরম আদা-লেবু চায়ের ধোঁয়া উঠছে আর বাইরে বৃষ্টির ছাঁট। চায়ের কাপের নিচে চাপা দেওয়া আরেকটা চিরকুট পেয়ে গেলে, যেটা ৩ নম্বর বইয়ের তাকের কথা বলছে!',
      kitsuAside: 'উমম~ বৃষ্টির দিনে এমন গরম চা পেলে আমার মন একেবারে ভালো হয়ে যায়!',
      emotion: 'happy',
      hpDelta: 10,
      energyDelta: 15,
      goldDelta: 10,
      gainedItem: 'গরম আদা-চা',
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'চায়ে চুমুক দিয়ে ৩ নম্বর তাকের নীল বই খুঁজতে যাও', hint: 'পরবর্তী ধাপ' },
        { id: 'c2', label: 'দোকানের গ্রামোফোনে হালকা Lo-fi রেকর্ড চালাও', hint: '+বোনাস মুড' },
      ],
      transitions: { c1: 'l_bookshelf', c2: 'l_bookshelf' },
    },
    l_shopkeeper: {
      nodeId: 'l_shopkeeper',
      sceneTitle: 'অধ্যায় ২ · দাদুর গল্প',
      narrative:
        'হাসিমুখে দাদু বললেন: "ওহ! এই স্টিকারটা শহরের পুরনো এক শিল্পী রেখে গিয়েছিলেন—বলেছিলেন যে বৃষ্টি ভালোবাসে, সেই যেন তিন নম্বর তাকের নীল ডায়েরিটা পায়!"',
      kitsuAside: 'শুনলে? আমাদের কথাই যেন বলেছে! চলো দেখি তো~',
      emotion: 'caring',
      hpDelta: 5,
      energyDelta: 5,
      goldDelta: 20,
      status: 'ongoing',
      choices: [
        { id: 'c1', label: 'দাদুকে ধন্যবাদ দিয়ে ৩ নম্বর তাকে এগোও', hint: 'এগিয়ে চলো' },
        { id: 'c2', label: 'কিৎসুর জন্য একটা ছোট্ট বুকমার্ক কিনে নাও', hint: '+খুশি' },
      ],
      transitions: { c1: 'l_bookshelf', c2: 'l_bookshelf' },
    },
    l_bookshelf: {
      nodeId: 'l_bookshelf',
      sceneTitle: 'অধ্যায় ৩ · নীল মলাটের উপহার',
      narrative:
        'নীল মলাটের বইটা খুলতেই ভেতরে পাওয়া গেল একটি ভিন্টেজ পিতলের বেল আর হাতে লেখা মিষ্টি বাংলা গানের কলি। গ্রামোফোনে রেকর্ডটা বসাতেই বৃষ্টিস্নাত ঘরটা সুরে ভরে গেল!',
      kitsuAside: 'ইশ... আমার স্কার্ফের ঘণ্টার সাথে এই সুরটা কী দারুণ মিলছে! ধন্যবাদ এত সুন্দর একটা সন্ধ্যা উপহার দেওয়ার জন্য~',
      emotion: 'shy',
      hpDelta: 15,
      energyDelta: 20,
      goldDelta: 50,
      gainedItem: 'ভিন্টেজ সুরের রেকর্ড',
      status: 'victory',
      choices: [],
      transitions: {},
    },
  },
};

export function createNewStorySession(params: {
  genre: StoryGenreId;
  mode?: 'ai' | 'offline';
  customPremise?: string;
}): StoryRpgSession {
  const meta = STORY_GENRES.find((g) => g.id === params.genre) || STORY_GENRES[0];
  const starterNode = OFFLINE_STORIES[meta.id].start;
  const title = params.customPremise?.trim()
    ? `${meta.titleBn}: ${params.customPremise.trim().slice(0, 42)}`
    : meta.defaultStoryTitle;

  return {
    id: `story-${Date.now().toString(36)}`,
    genre: meta.id,
    title,
    chapter: 1,
    maxChapters: 5,
    stats: {
      ...meta.starterStats,
      items: [...meta.starterStats.items],
    },
    currentStep: {
      nodeId: starterNode.nodeId,
      sceneTitle: starterNode.sceneTitle,
      narrative: starterNode.narrative,
      kitsuAside: starterNode.kitsuAside,
      emotion: starterNode.emotion,
      hpDelta: 0,
      energyDelta: 0,
      goldDelta: 0,
      status: 'ongoing',
      choices: starterNode.choices,
      usedAi: false,
    },
    history: [],
    mode: params.mode || 'ai',
    customPremise: params.customPremise?.trim() || undefined,
  };
}

export function applyStoryStepToStats(
  current: StoryRpgStats,
  step: Pick<
    StoryRpgStepOutcome,
    'hpDelta' | 'energyDelta' | 'goldDelta' | 'gainedItem' | 'usedItem'
  >
): StoryRpgStats {
  const nextHp = Math.max(0, Math.min(current.maxHp, current.hp + (step.hpDelta || 0)));
  const nextEnergy = Math.max(0, Math.min(100, current.energy + (step.energyDelta || 0)));
  const nextGold = Math.max(0, current.gold + (step.goldDelta || 0));

  let nextItems = [...current.items];
  if (step.usedItem) {
    nextItems = nextItems.filter((item) => item !== step.usedItem);
  }
  if (step.gainedItem && !nextItems.includes(step.gainedItem)) {
    nextItems.push(step.gainedItem);
  }

  return {
    ...current,
    hp: nextHp,
    energy: nextEnergy,
    gold: nextGold,
    items: nextItems.slice(0, 10),
  };
}

export function formatDeltaSummary(step: StoryRpgStepOutcome): string {
  const parts: string[] = [];
  if (step.hpDelta !== 0) parts.push(`${step.hpDelta > 0 ? '+' : ''}${step.hpDelta} HP`);
  if (step.energyDelta !== 0)
    parts.push(`${step.energyDelta > 0 ? '+' : ''}${step.energyDelta} Energy`);
  if (step.goldDelta !== 0) parts.push(`${step.goldDelta > 0 ? '+' : ''}${step.goldDelta} Gold`);
  if (step.gainedItem) parts.push(`+${step.gainedItem}`);
  return parts.join(' · ');
}

export function advanceOfflineStorySession(
  session: StoryRpgSession,
  action: { choiceId?: string; customActionText?: string }
): {
  nextSession: StoryRpgSession;
  stepOutcome: StoryRpgStepOutcome;
  actionLabel: string;
} {
  const graph = OFFLINE_STORIES[session.genre];
  const currentNode = graph[session.currentStep.nodeId] || graph.start;

  let chosenChoice = action.choiceId
    ? currentNode.choices.find((c) => c.id === action.choiceId)
    : undefined;

  if (!chosenChoice && action.customActionText) {
    const t = action.customActionText.toLowerCase();
    // Smartly match keywords to one of the current choices
    if (/বই|নোট|ডায়েরি|খাম|পড়|চিঠি|স্ক্যান|ডিকোড|কোড|read|decode|search/.test(t)) {
      chosenChoice = currentNode.choices[0];
    } else if (/দরজা|চা|আগু|জোর|আক্রমণ|শর্ট|আলো|open|drink|tea|light/.test(t)) {
      chosenChoice = currentNode.choices[1] || currentNode.choices[0];
    } else {
      chosenChoice = currentNode.choices[currentNode.choices.length - 1] || currentNode.choices[0];
    }
  }

  if (!chosenChoice) {
    chosenChoice = currentNode.choices[0];
  }

  const nextNodeId = (chosenChoice && currentNode.transitions[chosenChoice.id]) || 'start';
  const nextNode = graph[nextNodeId] || graph.start;
  const actionLabel = action.customActionText?.trim() || chosenChoice?.label || 'এগিয়ে যাও';

  const stepOutcome: StoryRpgStepOutcome = {
    nodeId: nextNode.nodeId,
    sceneTitle: nextNode.sceneTitle,
    narrative: nextNode.narrative,
    kitsuAside: nextNode.kitsuAside,
    emotion: nextNode.emotion,
    hpDelta: nextNode.hpDelta,
    energyDelta: nextNode.energyDelta,
    goldDelta: nextNode.goldDelta,
    gainedItem: nextNode.gainedItem,
    usedItem: nextNode.usedItem,
    status: nextNode.status,
    choices: nextNode.choices,
    usedAi: false,
  };

  const nextStats = applyStoryStepToStats(session.stats, stepOutcome);
  if (nextStats.hp <= 0) {
    stepOutcome.status = 'defeat';
    stepOutcome.choices = [];
  }

  const nextSession: StoryRpgSession = {
    ...session,
    chapter: Math.min(session.maxChapters, session.chapter + 1),
    stats: nextStats,
    currentStep: stepOutcome,
    history: [
      ...session.history,
      {
        id: `turn-${session.chapter}-${Date.now()}`,
        chapter: session.chapter,
        userAction: actionLabel,
        sceneTitle: session.currentStep.sceneTitle,
        narrative: session.currentStep.narrative,
        kitsuAside: session.currentStep.kitsuAside,
        deltaSummary: formatDeltaSummary(stepOutcome),
      },
    ],
  };

  return { nextSession, stepOutcome, actionLabel };
}
