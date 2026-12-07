import { supportsFootballProduction } from './football.mjs';

const footballReferences = [
  {
    id: 'ea-rush-cameras',
    title: '小场比赛的转播机位',
    credit: 'EA SPORTS FC 25 Rush · EA 官方开发说明',
    url: 'https://www.ea.com/games/ea-sports-fc/fc-25/news/pitch-notes-fc-25-rush-deep-dive#rush-cameras',
    imageUrl: 'https://drop-assets.ea.com/images/1gwnSSEsi41uhGA7kslAm1/ec320bd9dba6b7ad038434fb7088f159/Rush_Cameras2.jpg',
    observation: '官方用同一个小场比赛对照转播、战术广角、低位跟随和端到端机位，可以直接比较视野与动作距离。',
    application: '用同一段传跑试两个常规机位，比较能否同时看清持球人、接应者和禁区线。',
  },
  {
    id: 'efootball-stadium',
    title: '草皮、灯光与看台分层',
    credit: 'eFootball v5.0 · KONAMI 官方更新说明',
    url: 'https://www.konami.com/efootball/en/page/v5/versioninfo_v5-00',
    imageUrl: 'https://img.konami.com/efootball/s/img/page/v5/custom-stadium_yamal.jpg',
    observation: '官方分别展示看台定制和移动平台草皮、照明升级，可观察座席大色块与比赛区域的层次。',
    application: '黄昏球场先压低看台亮度，再检查球衣、草皮和禁区线在主机位是否清楚。',
  },
  {
    id: 'rematch-action-camera',
    title: '靠近动作的射门构图',
    credit: 'REMATCH · Sloclap 图像及开发者访谈',
    url: 'https://www.unrealengine.com/developer-interviews/rematch-reinvents-football-using-unreal-engine-5',
    imageUrl: 'https://cms-assets.unrealengine.com/AiKUh5PQCTaOFnmJDZJBfz/resize=width:1200/quality=value:90/auto_image/cmfodazg62eot07ohbnz4qiwu',
    observation: '团队说明第三人称机位如何让出脚更有力度，同时保留瞄准和空间判断。',
    application: '弧线特写取景时检查球、门将和门框的位置关系，结果明确后及时回到比赛主机位。',
  },
];

const generalReferences = [
  {
    id: 'celeste-screen-readability',
    title: '用一屏组织平台动作',
    credit: 'Celeste · 开发商页面与游戏截图',
    url: 'https://maddymakesgamesinc.itch.io/celeste',
    imageUrl: 'https://img.itch.zone/aW1hZ2UvMjE2OTk2LzEwMjQyODAucG5n/original/Nt%2FcfZ.png',
    observation: '官方介绍手工关卡按屏组织，玩家围绕跳跃、空冲和攀爬行动。',
    application: '用轮廓和明度区分落脚面、危险与背景，最强对比留给当前动作和目标。',
  },
  {
    id: 'short-hike-pixel-3d',
    title: '像素化 3D 的物体可读性',
    credit: 'A Short Hike · Adam Robinson-Yu 开发笔记',
    url: 'https://blog.playstation.com/2021/08/05/crafting-a-tiny-open-world-a-look-behind-the-scenes-at-the-creation-of-a-short-hike/',
    imageUrl: 'https://ashorthike.com/press/images/screen3.png',
    observation: '作者说明用低分辨率像素感、统一平涂和柔和描边保持场景中的物体可读。',
    application: '给地标和可互动对象保留清楚轮廓，让大块地形组织远近层次。',
  },
  {
    id: 'sable-landmarks',
    title: '用地标牵引自由探索',
    credit: 'Sable · Raw Fury 官方项目页',
    url: 'https://rawfury.com/games/sable/',
    imageUrl: 'https://rawfury.com/wp-content/uploads/2020/10/02-Badlands.png',
    observation: '发行商把古迹和飞船残骸列为探索目标，官方图可观察目标与开阔地景的关系。',
    application: '用大色块和留白衬托少数方向地标，先测试它们能否从常用机位认出来。',
  },
];

export function visualReferences(project) {
  if (supportsFootballProduction(project)) return footballReferences;
  const idea = [project.concept?.summary, project.concept?.moment, project.concept?.scope].join(' ');
  return /2\s*d|横版|平台跳跃|像素/i.test(idea)
    ? generalReferences.slice(0, 2)
    : generalReferences.slice(1);
}
