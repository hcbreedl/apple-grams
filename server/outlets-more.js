// More outlets, one country per line: "domain=Name" or "domain=Name@owner" when several outlets share an owner and must count once.
// Kept apart from outlets.js, which holds the tiers and the outlets that need a note.
export const MORE = {
  wire: `
IN ptinews.com=Press Trust of India; aninews.in=ANI News
ES europapress.es=Europa Press; servimedia.es=Servimedia
IT adnkronos.com=Adnkronos; agi.it=AGI
KR yna.co.kr=Yonhap
JP jiji.com=Jiji Press
TW focustaiwan.tw=Focus Taiwan (CNA); cna.com.tw=CNA (Taiwan)@focustaiwan.tw
UA interfax.com.ua=Interfax-Ukraine; unian.info=UNIAN; unian.net=UNIAN@unian.info
PT lusa.pt=Lusa
CA thecanadianpress.com=The Canadian Press
AU aap.com.au=AAP
AF pajhwok.com=Pajhwok Afghan News`,
  established: `
US nypost.com=New York Post@news-corp; marketwatch.com=MarketWatch@news-corp; barrons.com=Barron’s@news-corp; washingtontimes.com=The Washington Times; washingtonexaminer.com=Washington Examiner; bostonglobe.com=The Boston Globe; inquirer.com=The Philadelphia Inquirer; seattletimes.com=The Seattle Times; startribune.com=Star Tribune; dallasnews.com=The Dallas Morning News; texastribune.org=The Texas Tribune; csmonitor.com=The Christian Science Monitor
US businessinsider.com=Business Insider@axel-springer; politico.eu=Politico Europe@axel-springer; semafor.com=Semafor; democracynow.org=Democracy Now!; vox.com=Vox; slate.com=Slate; thedailybeast.com=The Daily Beast; theintercept.com=The Intercept; motherjones.com=Mother Jones; nationalreview.com=National Review; reason.com=Reason; huffpost.com=HuffPost; ms.now=MS NOW; msnbc.com=MS NOW@ms.now; fortune.com=Fortune; forbes.com=Forbes; newsnationnow.com=NewsNation@nexstar; scrippsnews.com=Scripps News@scripps; foxbusiness.com=Fox Business@foxnews.com; newyorker.com=The New Yorker@conde-nast; wired.com=WIRED@conde-nast; stripes.com=Stars and Stripes
US laopinion.com=La Opinión@impremedia; eldiariony.com=El Diario NY@impremedia; diariolasamericas.com=Diario Las Américas; americateve.com=América TeVé
GB telegraph.co.uk=The Telegraph; dailymail.co.uk=Daily Mail@dmgt; inews.co.uk=The i Paper@dmgt; metro.co.uk=Metro (UK)@dmgt; mirror.co.uk=Daily Mirror@reach; express.co.uk=Daily Express@reach; thesun.co.uk=The Sun (UK)@news-corp; thetimes.co.uk=The Times@news-corp; itv.com=ITV News; channel4.com=Channel 4 News; standard.co.uk=The Standard; heraldscotland.com=The Herald (Scotland)@newsquest; thenational.scot=The National (Scotland)@newsquest; scotsman.com=The Scotsman
IE irishtimes.com=The Irish Times; rte.ie=RTÉ; independent.ie=Irish Independent; thejournal.ie=The Journal
CA globalnews.ca=Global News; ctvnews.ca=CTV News; nationalpost.com=National Post@postmedia; thestar.com=Toronto Star; lapresse.ca=La Presse; radio-canada.ca=Radio-Canada@cbc.ca
AU smh.com.au=The Sydney Morning Herald@nine; theage.com.au=The Age@nine; afr.com=Australian Financial Review@nine; 9news.com.au=9News@nine; theaustralian.com.au=The Australian@news-corp; news.com.au=news.com.au@news-corp; sbs.com.au=SBS News; 7news.com.au=7NEWS
NZ rnz.co.nz=RNZ; nzherald.co.nz=The New Zealand Herald; stuff.co.nz=Stuff; 1news.co.nz=1News
FR lefigaro.fr=Le Figaro; liberation.fr=Libération; leparisien.fr=Le Parisien; francetvinfo.fr=franceinfo; franceinfo.fr=franceinfo@francetvinfo.fr; bfmtv.com=BFM TV; tf1info.fr=TF1 Info; ouest-france.fr=Ouest-France; mediapart.fr=Mediapart; euronews.com=Euronews
DE tagesschau.de=Tagesschau; zdf.de=ZDF; zdfheute.de=ZDFheute@zdf.de; zeit.de=Die Zeit; sueddeutsche.de=Süddeutsche Zeitung; faz.net=FAZ; welt.de=Die Welt@axel-springer; bild.de=Bild@axel-springer; n-tv.de=n-tv@rtl; stern.de=Stern@rtl; tagesspiegel.de=Der Tagesspiegel
IT corriere.it=Corriere della Sera; repubblica.it=la Repubblica@gedi; lastampa.it=La Stampa@gedi; ilsole24ore.com=Il Sole 24 Ore; rainews.it=Rai News; ilfattoquotidiano.it=Il Fatto Quotidiano
ES lavanguardia.com=La Vanguardia@godo; rac1.cat=RAC1@godo; abc.es=ABC (Spain); elperiodico.com=El Periódico; 20minutos.es=20minutos; publico.es=Público; elconfidencial.com=El Confidencial; eldiario.es=elDiario.es; larazon.es=La Razón@planeta; lasexta.com=laSexta@planeta; antena3.com=Antena 3@planeta; cadenaser.com=Cadena SER@prisa; as.com=AS@prisa; cope.es=COPE; telecinco.es=Telecinco@mediaset-es; cuatro.com=Cuatro@mediaset-es; elespanol.com=El Español
PT publico.pt=Público (Portugal); rtp.pt=RTP; expresso.pt=Expresso
NL nos.nl=NOS; nltimes.nl=NL Times; nrc.nl=NRC; volkskrant.nl=de Volkskrant
BE brusselstimes.com=The Brussels Times; vrt.be=VRT; rtbf.be=RTBF
CH swissinfo.ch=SWI swissinfo.ch@srg-ssr; srf.ch=SRF@srg-ssr; rts.ch=RTS@srg-ssr; nzz.ch=NZZ
SE svt.se=SVT; dn.se=Dagens Nyheter; aftonbladet.se=Aftonbladet@schibsted
NO nrk.no=NRK; vg.no=VG@schibsted
DK dr.dk=DR; politiken.dk=Politiken
FI yle.fi=Yle; hs.fi=Helsingin Sanomat
PL notesfrompoland.com=Notes from Poland; tvn24.pl=TVN24; wyborcza.pl=Gazeta Wyborcza; rp.pl=Rzeczpospolita
UA pravda.com.ua=Ukrainska Pravda; suspilne.media=Suspilne; liga.net=LIGA.net
RU themoscowtimes.com=The Moscow Times; novayagazeta.eu=Novaya Gazeta Europe; theins.ru=The Insider; zona.media=Mediazona; kommersant.ru=Kommersant
TR hurriyetdailynews.com=Hürriyet Daily News; bianet.org=Bianet; cumhuriyet.com.tr=Cumhuriyet
IL jpost.com=The Jerusalem Post; ynetnews.com=Ynet; ynet.co.il=Ynet@ynetnews.com; i24news.tv=i24NEWS
LB lorientlejour.com=L’Orient-Le Jour; today.lorientlejour.com=L’Orient Today@lorientlejour.com; naharnet.com=Naharnet
AE gulfnews.com=Gulf News; khaleejtimes.com=Khaleej Times
IN timesofindia.indiatimes.com=The Times of India@times-group; economictimes.indiatimes.com=The Economic Times@times-group; economictimes.com=The Economic Times@times-group; hindustantimes.com=Hindustan Times@ht-media; livemint.com=Mint@ht-media; indianexpress.com=The Indian Express; ndtv.com=NDTV; indiatoday.in=India Today; theprint.in=ThePrint; thewire.in=The Wire (India); scroll.in=Scroll.in; deccanherald.com=Deccan Herald; telegraphindia.com=The Telegraph (India)@abp; abplive.com=ABP Live@abp; tribuneindia.com=The Tribune (India); news18.com=News18@network18; cnbctv18.com=CNBC-TV18@network18; firstpost.com=Firstpost@network18; moneycontrol.com=Moneycontrol@network18; wionews.com=WION@zee; zeenews.india.com=Zee News@zee; outlookindia.com=Outlook India; business-standard.com=Business Standard
PK dawn.com=Dawn; geo.tv=Geo News@jang; thenews.com.pk=The News International@jang; tribune.com.pk=The Express Tribune
BD thedailystar.net=The Daily Star; bdnews24.com=bdnews24.com; prothomalo.com=Prothom Alo
LK newsfirst.lk=News 1st; dailymirror.lk=Daily Mirror (Sri Lanka); adaderana.lk=Ada Derana
NP kathmandupost.com=The Kathmandu Post
AF tolonews.com=TOLOnews; amu.tv=Amu TV; 8am.media=Hasht-e Subh
JP nhk.or.jp=NHK; asahi.com=The Asahi Shimbun; mainichi.jp=The Mainichi; yomiuri.co.jp=The Yomiuri Shimbun; japannews.yomiuri.co.jp=The Japan News@yomiuri.co.jp
KR koreaherald.com=The Korea Herald; koreatimes.co.kr=The Korea Times; koreajoongangdaily.joins.com=Korea JoongAng Daily; chosun.com=The Chosun Ilbo; donga.com=The Dong-A Ilbo; hani.co.kr=Hankyoreh; kmib.co.kr=Kukmin Ilbo; mk.co.kr=Maeil Business Newspaper; kbs.co.kr=KBS
TW taipeitimes.com=Taipei Times; taiwannews.com.tw=Taiwan News
HK hongkongfp.com=Hong Kong Free Press
SG channelnewsasia.com=CNA (Singapore)
MY malaymail.com=Malay Mail; freemalaysiatoday.com=Free Malaysia Today
ID thejakartapost.com=The Jakarta Post@kompas; kompas.com=Kompas@kompas; tempo.co=Tempo; detik.com=detikcom
PH rappler.com=Rappler; inquirer.net=Philippine Daily Inquirer; philstar.com=The Philippine Star; gmanetwork.com=GMA News; abs-cbn.com=ABS-CBN News
TH bangkokpost.com=Bangkok Post; nationthailand.com=The Nation Thailand
MM irrawaddy.com=The Irrawaddy; myanmar-now.org=Myanmar Now
ZA news24.com=News24; dailymaverick.co.za=Daily Maverick; timeslive.co.za=TimesLIVE; iol.co.za=IOL
NG punchng.com=The Punch; premiumtimesng.com=Premium Times; channelstv.com=Channels Television; vanguardngr.com=Vanguard (Nigeria)
KE nation.africa=Nation (Kenya); theeastafrican.co.ke=The EastAfrican@nation.africa; the-star.co.ke=The Star (Kenya)
ET addisstandard.com=Addis Standard
MX milenio.com=Milenio; excelsior.com.mx=Excélsior; reforma.com=Reforma; animalpolitico.com=Animal Político; proceso.com.mx=Proceso; elfinanciero.com.mx=El Financiero; eleconomista.com.mx=El Economista; sinembargo.mx=SinEmbargo; aristeguinoticias.com=Aristegui Noticias; unotv.com=Uno TV; nmas.com.mx=N+@televisaunivision; latinus.us=Latinus; heraldodemexico.com.mx=El Heraldo de México
AR lanacion.com.ar=La Nación (Argentina); pagina12.com.ar=Página/12; ambito.com=Ámbito; perfil.com=Perfil; cronica.com.ar=Crónica; a24.com=A24; c5n.com=C5N; tn.com.ar=Todo Noticias@clarin; radiomitre.cienradios.com=Radio Mitre@clarin; lavoz.com.ar=La Voz@clarin; cronista.com=El Cronista; lagaceta.com.ar=La Gaceta; rionegro.com.ar=Río Negro
CL latercera.com=La Tercera; emol.com=Emol; biobiochile.cl=BioBioChile; cooperativa.cl=Cooperativa; eldesconcierto.cl=El Desconcierto; elmostrador.cl=El Mostrador; t13.cl=T13; cnnchile.com=CNN Chile; ex-ante.cl=Ex-Ante; meganoticias.cl=Meganoticias
CO eltiempo.com=El Tiempo; elespectador.com=El Espectador@valorem; bluradio.com=Blu Radio@valorem; noticiascaracol.com=Noticias Caracol@valorem; semana.com=Semana; noticiasrcn.com=Noticias RCN@rcn; rcnradio.com=RCN Radio@rcn; lafm.com.co=La FM@rcn; elcolombiano.com=El Colombiano; elheraldo.co=El Heraldo (Colombia); wradio.com.co=W Radio@prisa; caracol.com.co=Caracol Radio@prisa; lasillavacia.com=La Silla Vacía; pulzo.com=Pulzo
PE elcomercio.pe=El Comercio (Peru)@el-comercio-pe; gestion.pe=Gestión@el-comercio-pe; larepublica.pe=La República (Peru); rpp.pe=RPP
EC eluniverso.com=El Universo; elcomercio.com=El Comercio (Ecuador); primicias.ec=Primicias; ecuavisa.com=Ecuavisa; expreso.ec=Expreso
BO eldeber.com.bo=El Deber; lostiempos.com=Los Tiempos; unitel.bo=Unitel
UY elpais.com.uy=El País (Uruguay); elobservador.com.uy=El Observador; ladiaria.com.uy=la diaria; montevideo.com.uy=Montevideo Portal
PY abc.com.py=ABC Color; ultimahora.com=Última Hora
VE talcualdigital.com=TalCual; runrun.es=Runrunes; elpitazo.net=El Pitazo; lapatilla.com=La Patilla
PA prensa.com=La Prensa (Panama); tvn-2.com=TVN Noticias; telemetro.com=Telemetro
CR nacion.com=La Nación (Costa Rica); crhoy.com=CRHoy; teletica.com=Teletica; ticotimes.net=The Tico Times
NI confidencial.digital=Confidencial; laprensani.com=La Prensa (Nicaragua)
HN laprensa.hn=La Prensa (Honduras)@opsa; elheraldo.hn=El Heraldo (Honduras)@opsa
SV elfaro.net=El Faro; laprensagrafica.com=La Prensa Gráfica; elsalvador.com=El Diario de Hoy
GT prensalibre.com=Prensa Libre
PR elnuevodia.com=El Nuevo Día@gfr; primerahora.com=Primera Hora@gfr
BR globo.com=Globo; estadao.com.br=Estadão; cnnbrasil.com.br=CNN Brasil; agenciabrasil.ebc.com.br=Agência Brasil
JM jamaica-gleaner.com=The Gleaner; jamaicaobserver.com=Jamaica Observer`,
  local: `
US cbs12.com=WPEC CBS12@sinclair; cbsaustin.com=KEYE CBS Austin@sinclair; local12.com=WKRC Local 12@sinclair; wjla.com=WJLA@sinclair; komonews.com=KOMO News@sinclair; katu.com=KATU@sinclair; foxbaltimore.com=WBFF@sinclair; thenationaldesk.com=The National News Desk@sinclair
US wfla.com=WFLA@nexstar; ktla.com=KTLA@nexstar; wgntv.com=WGN@nexstar; kron4.com=KRON4@nexstar; turnto23.com=23ABC Bakersfield@scripps; wmar2news.com=WMAR 2 News@scripps; wptv.com=WPTV@scripps; denver7.com=Denver7@scripps; fox2detroit.com=FOX 2 Detroit@foxnews.com; fox5ny.com=FOX 5 New York@foxnews.com; fox35orlando.com=FOX 35 Orlando@foxnews.com; fox13news.com=FOX 13 Tampa Bay@foxnews.com; livenowfox.com=LiveNOW from FOX@foxnews.com; wsvn.com=WSVN 7 News; clickorlando.com=WKMG@graham; news4jax.com=WJXT@graham; click2houston.com=KPRC@graham; wesh.com=WESH@hearst; kcra.com=KCRA@hearst; houstonchronicle.com=Houston Chronicle@hearst; sfchronicle.com=San Francisco Chronicle@hearst; nbcwashington.com=NBC4 Washington@nbcnews.com; nbclosangeles.com=NBC Los Angeles@nbcnews.com; nbcnewyork.com=NBC New York@nbcnews.com; abc7.com=ABC7 Los Angeles@abcnews.go.com; abc7ny.com=ABC7 New York@abcnews.go.com
US syracuse.com=Syracuse.com@advance; nj.com=NJ.com@advance; al.com=AL.com@advance; cleveland.com=Cleveland.com@advance; oregonlive.com=The Oregonian@advance; sacbee.com=The Sacramento Bee@mcclatchy; charlotteobserver.com=The Charlotte Observer@mcclatchy; kansascity.com=The Kansas City Star@mcclatchy; star-telegram.com=Fort Worth Star-Telegram@mcclatchy; orlandosentinel.com=Orlando Sentinel@alden; chicagotribune.com=Chicago Tribune@alden; nydailynews.com=New York Daily News@alden; mercurynews.com=The Mercury News@alden; denverpost.com=The Denver Post@alden; tampabay.com=Tampa Bay Times; azcentral.com=The Arizona Republic@gannett; freep.com=Detroit Free Press@gannett; palmbeachpost.com=The Palm Beach Post@gannett; opb.org=OPB; wusf.org=WUSF; kqed.org=KQED; gothamist.com=Gothamist; laist.com=LAist; miaminewtimes.com=Miami New Times
DO elcaribe.com.do=El Caribe; hoy.com.do=Hoy; acento.com.do=Acento; dr1.com=DR1; deultimominuto.com=De Último Minuto
AG antiguaobserver.com=Antigua Observer
BS tribune242.com=The Tribune (Bahamas); thenassauguardian.com=The Nassau Guardian
KY caymancompass.com=Cayman Compass
TT trinidadexpress.com=Trinidad Express; newsday.co.tt=Trinidad and Tobago Newsday
BB barbadostoday.bb=Barbados Today
GY stabroeknews.com=Stabroek News
MX yucatan.com.mx=Diario de Yucatán; novedadesyucatan.com=Novedades Yucatán; proyectopuente.com.mx=Proyecto Puente; poresto.net=Por Esto
CU cafefuerte.com=Café Fuerte; cubanosporelmundo.com=Cubanos por el Mundo
ES noticiasdenavarra.com=Diario de Noticias de Navarra; lne.es=La Nueva España`,
  specialist: `
US aviationweek.com=Aviation Week; flightglobal.com=FlightGlobal; ainonline.com=AIN; simpleflying.com=Simple Flying; theaviationist.com=The Aviationist; airandspaceforces.com=Air & Space Forces Magazine; military.com=Military.com; taskandpurpose.com=Task & Purpose; navytimes.com=Navy Times@sightline; armytimes.com=Army Times@sightline; airforcetimes.com=Air Force Times@sightline; c4isrnet.com=C4ISRNET@sightline; insidedefense.com=Inside Defense; defensescoop.com=DefenseScoop@scoop; cyberscoop.com=CyberScoop@scoop; dronexl.co=DroneXL; foreignpolicy.com=Foreign Policy; foreignaffairs.com=Foreign Affairs@cfr.org; warontherocks.com=War on the Rocks; statnews.com=STAT; cidrap.umn.edu=CIDRAP; arstechnica.com=Ars Technica@conde-nast; theverge.com=The Verge; techcrunch.com=TechCrunch; 404media.co=404 Media; law.com=Law.com; law360.com=Law360; spacenews.com=SpaceNews; al-monitor.com=Al-Monitor
GB theregister.com=The Register; seatrade-maritime.com=Seatrade Maritime; chathamhouse.org=Chatham House; iiss.org=IISS; middleeasteye.net=Middle East Eye`,
  govfunded: `
US vozdeamerica.com=Voz de América@us-gov-media; rfa.org=Radio Free Asia@us-gov-media; alhurra.com=Alhurra@us-gov-media
UA ukrinform.net=Ukrinform@ua-gov
IQ rudaw.net=Rudaw@krg; kurdistan24.net=Kurdistan 24@krg
HK rthk.hk=RTHK@hk-gov`,
  statemedia: `
SY sana.sy=SANA@sy-state
EG ahram.org.eg=Al-Ahram@eg-state; sis.gov.eg=State Information Service@eg-state
SA alarabiya.net=Al Arabiya@sa-state; spa.gov.sa=Saudi Press Agency@sa-state; aawsat.com=Asharq Al-Awsat@sa-state; arabnews.com=Arab News@sa-state
AE wam.ae=WAM@ae-state; thenationalnews.com=The National (UAE)@ae-state
RU sputniknews.com=Sputnik@ru-state; iz.ru=Izvestia@ru-state; actualidad.rt.com=RT en Español@ru-state; mundo.sputniknews.com=Sputnik Mundo@ru-state
CN spanish.xinhuanet.com=Xinhua Español@cn-state; people.cn=People’s Daily@cn-state; ecns.cn=China News Service@cn-state
IR mehrnews.com=Mehr News@ir-state; farsnews.ir=Fars News@ir-state; hispantv.com=HispanTV@ir-state; tehrantimes.com=Tehran Times@ir-state
VN vnexpress.net=VnExpress@vn-state; vietnamnews.vn=Việt Nam News@vn-state; vietnamplus.vn=VietnamPlus@vn-state
BY belta.by=BelTA@by-state
NI el19digital.com=El 19 Digital@ni-state
VE avn.info.ve=AVN@ve-state; ultimasnoticias.com.ve=Últimas Noticias@ve-state`,
  advocacy: `
LB almanar.com.lb=Al-Manar (Hezbollah); almayadeen.net=Al Mayadeen
AR resumenlatinoamericano.org=Resumen Latinoamericano
US peoplesdispatch.org=Peoples Dispatch; theepochtimes.com=The Epoch Times@epoch; ntd.com=NTD@epoch; breitbart.com=Breitbart
ES prisonersdefenders.org=Prisoners Defenders
CU cubalex.org=Cubalex; observacuba.org=Cuban Observatory of Human Rights`,
  aggregator: `
US inkl.com=inkl; tradingview.com=TradingView; investing.com=Investing.com; magzter.com=Magzter; newscord.org=NewsCord; forth.news=Forth.News; benzinga.com=Benzinga; hellenicshippingnews.com=Hellenic Shipping News; zerohedge.com=ZeroHedge; pressreader.com=PressReader; upday.com=upday; clashreport.com=Clash Report; liveuamap.com=Liveuamap; realcleardefense.com=RealClearDefense; citizenfreepress.com=Citizen Free Press`,
};
export const OWNER_NAMES = {
  'axel-springer': 'Axel Springer (Politico, Business Insider, Welt, Bild)', nexstar: 'Nexstar (The Hill, NewsNation, local stations)', scripps: 'Scripps stations', sinclair: 'Sinclair stations', hearst: 'Hearst', graham: 'Graham Media stations', advance: 'Advance Local', alden: 'Alden / Tribune papers', gannett: 'Gannett / USA Today network', impremedia: 'ImpreMedia', dmgt: 'Daily Mail group', reach: 'Reach (Mirror, Express)', newsquest: 'Newsquest', nine: 'Nine (Australia)', 'conde-nast': 'Condé Nast', planeta: 'Atresmedia / Planeta', prisa: 'PRISA (El País, SER)', godo: 'Grupo Godó', 'mediaset-es': 'Mediaset España', gedi: 'GEDI', 'srg-ssr': 'Swiss public broadcaster', schibsted: 'Schibsted', rtl: 'RTL Germany',
  'times-group': 'The Times Group (India)', 'ht-media': 'HT Media', abp: 'ABP Group', network18: 'Network18', zee: 'Zee Media', jang: 'Jang Group', kompas: 'Kompas Gramedia', televisaunivision: 'TelevisaUnivision', clarin: 'Grupo Clarín', valorem: 'Valorem (El Espectador, Blu, Caracol TV)', rcn: 'RCN', 'el-comercio-pe': 'Grupo El Comercio (Peru)', opsa: 'OPSA (Honduras)', gfr: 'GFR Media', postmedia: 'Postmedia', scoop: 'Scoop News Group', epoch: 'The Epoch Times / NTD', krg: 'Kurdistan Region parties and government',
  'sy-state': 'Syrian state', 'eg-state': 'Egyptian state', 'sa-state': 'Saudi state-linked media', 'ae-state': 'UAE state-linked media', 'vn-state': 'Vietnamese state', 'by-state': 'Belarusian state', 'ni-state': 'Nicaraguan state', 'ua-gov': 'Ukrainian government', 'hk-gov': 'Hong Kong government',
};
