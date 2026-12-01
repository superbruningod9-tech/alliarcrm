// Coordenadas (lat, lng) das principais cidades brasileiras por estado.
// Usado para centralizar o mapa de descoberta e filtrar por UF + município.

export interface BrCity { name: string; lat: number; lng: number; }

export interface BrState { uf: string; name: string; capital: string; lat: number; lng: number; cities: BrCity[]; }

const cap = (name: string, lat: number, lng: number): BrCity => ({ name, lat, lng });

export const BR_STATES: BrState[] = [
  { uf: "AC", name: "Acre", capital: "Rio Branco", lat: -9.9754, lng: -67.8249, cities: [
    cap("Rio Branco", -9.9754, -67.8249), cap("Cruzeiro do Sul", -7.6278, -72.675), cap("Sena Madureira", -9.0656, -68.6569), cap("Tarauacá", -8.1614, -70.7656), cap("Feijó", -8.1642, -70.3536) ] },
  { uf: "AL", name: "Alagoas", capital: "Maceió", lat: -9.6498, lng: -35.7089, cities: [
    cap("Maceió", -9.6498, -35.7089), cap("Arapiraca", -9.7525, -36.6611), cap("Rio Largo", -9.4778, -35.8378), cap("Palmeira dos Índios", -9.4042, -36.6272), cap("União dos Palmares", -9.1625, -36.0314), cap("Penedo", -10.2906, -36.5858) ] },
  { uf: "AP", name: "Amapá", capital: "Macapá", lat: 0.0349, lng: -51.0694, cities: [
    cap("Macapá", 0.0349, -51.0694), cap("Santana", 0.0583, -51.1828), cap("Laranjal do Jari", -0.84, -52.51), cap("Oiapoque", 3.84, -51.83), cap("Mazagão", -0.1167, -51.2833) ] },
  { uf: "AM", name: "Amazonas", capital: "Manaus", lat: -3.119, lng: -60.0217, cities: [
    cap("Manaus", -3.119, -60.0217), cap("Parintins", -2.6283, -56.7358), cap("Itacoatiara", -3.1431, -58.4442), cap("Manacapuru", -3.2997, -60.6206), cap("Coari", -4.085, -63.1414), cap("Tabatinga", -4.2333, -69.9333), cap("Maués", -3.3839, -57.7186) ] },
  { uf: "BA", name: "Bahia", capital: "Salvador", lat: -12.9777, lng: -38.5016, cities: [
    cap("Salvador", -12.9777, -38.5016), cap("Feira de Santana", -12.2664, -38.9664), cap("Vitória da Conquista", -14.8619, -40.8442), cap("Camaçari", -12.6975, -38.3242), cap("Itabuna", -14.7856, -39.2803), cap("Juazeiro", -9.4236, -40.5031), cap("Lauro de Freitas", -12.8933, -38.3253), cap("Ilhéus", -14.7939, -39.0464), cap("Jequié", -13.8581, -40.0836), cap("Barreiras", -12.1528, -44.99) ] },
  { uf: "CE", name: "Ceará", capital: "Fortaleza", lat: -3.7319, lng: -38.5267, cities: [
    cap("Fortaleza", -3.7319, -38.5267), cap("Caucaia", -3.7361, -38.6531), cap("Juazeiro do Norte", -7.2131, -39.3153), cap("Maracanaú", -3.8769, -38.6256), cap("Sobral", -3.6861, -40.3481), cap("Crato", -7.2342, -39.4092), cap("Itapipoca", -3.4942, -39.5789), cap("Quixadá", -4.9714, -39.0153) ] },
  { uf: "DF", name: "Distrito Federal", capital: "Brasília", lat: -15.7939, lng: -47.8828, cities: [
    cap("Brasília", -15.7939, -47.8828), cap("Taguatinga", -15.832, -48.058), cap("Ceilândia", -15.8167, -48.1039), cap("Samambaia", -15.865, -48.085), cap("Plano Piloto", -15.794, -47.883), cap("Águas Claras", -15.837, -48.026) ] },
  { uf: "ES", name: "Espírito Santo", capital: "Vitória", lat: -20.3155, lng: -40.3128, cities: [
    cap("Vitória", -20.3155, -40.3128), cap("Vila Velha", -20.3297, -40.2925), cap("Cariacica", -20.2644, -40.4203), cap("Serra", -20.1286, -40.3078), cap("Cachoeiro de Itapemirim", -20.8489, -41.1128), cap("Linhares", -19.3908, -40.0722), cap("São Mateus", -18.7164, -39.8589), cap("Colatina", -19.5394, -40.6303) ] },
  { uf: "GO", name: "Goiás", capital: "Goiânia", lat: -16.6869, lng: -49.2648, cities: [
    cap("Goiânia", -16.6869, -49.2648), cap("Anápolis", -16.3267, -48.9528), cap("Aparecida de Goiânia", -16.8239, -49.2439), cap("Rio Verde", -17.7981, -50.9278), cap("Luziânia", -16.2528, -48.2972), cap("Águas Lindas de Goiás", -15.7639, -48.2817), cap("Valparaíso de Goiás", -16.0683, -47.975), cap("Trindade", -16.6503, -49.4881) ] },
  { uf: "MA", name: "Maranhão", capital: "São Luís", lat: -2.5387, lng: -44.2825, cities: [
    cap("São Luís", -2.5387, -44.2825), cap("Imperatriz", -5.5264, -47.4917), cap("São José de Ribamar", -2.5622, -44.0561), cap("Timon", -5.0917, -42.8381), cap("Caxias", -4.8667, -43.3569), cap("Codó", -4.4553, -43.8858), cap("Paço do Lumiar", -2.5167, -44.1), cap("Açailândia", -4.9467, -47.5028) ] },
  { uf: "MT", name: "Mato Grosso", capital: "Cuiabá", lat: -15.6014, lng: -56.0979, cities: [
    cap("Cuiabá", -15.6014, -56.0979), cap("Várzea Grande", -15.6467, -56.1325), cap("Rondonópolis", -16.4675, -54.6356), cap("Sinop", -11.8647, -55.5094), cap("Tangará da Serra", -14.6228, -57.4933), cap("Cáceres", -16.0764, -57.6819), cap("Sorriso", -12.5425, -55.7217), cap("Lucas do Rio Verde", -13.0619, -55.9189) ] },
  { uf: "MS", name: "Mato Grosso do Sul", capital: "Campo Grande", lat: -20.4697, lng: -54.6201, cities: [
    cap("Campo Grande", -20.4697, -54.6201), cap("Dourados", -22.2211, -54.8058), cap("Três Lagoas", -20.7511, -51.6783), cap("Corumbá", -19.0086, -57.6517), cap("Ponta Porã", -22.5361, -55.7256), cap("Naviraí", -23.065, -54.1906), cap("Nova Andradina", -22.2342, -53.3439), cap("Aquidauana", -20.4678, -55.7872) ] },
  { uf: "MG", name: "Minas Gerais", capital: "Belo Horizonte", lat: -19.9167, lng: -43.9345, cities: [
    cap("Belo Horizonte", -19.9167, -43.9345), cap("Uberlândia", -18.9186, -48.2772), cap("Contagem", -19.9317, -44.0539), cap("Juiz de Fora", -21.7642, -43.3503), cap("Betim", -19.9678, -44.1983), cap("Montes Claros", -16.7281, -43.8581), cap("Ribeirão das Neves", -19.7669, -44.0867), cap("Uberaba", -19.7472, -47.9319), cap("Governador Valadares", -18.8511, -41.9494), cap("Ipatinga", -19.4681, -42.5375), cap("Sete Lagoas", -19.4658, -44.2467), cap("Divinópolis", -20.1389, -44.8828) ] },
  { uf: "PA", name: "Pará", capital: "Belém", lat: -1.4558, lng: -48.4902, cities: [
    cap("Belém", -1.4558, -48.4902), cap("Ananindeua", -1.3656, -48.3722), cap("Santarém", -2.4431, -54.7083), cap("Marabá", -5.3686, -49.1178), cap("Parauapebas", -6.0675, -49.9031), cap("Castanhal", -1.2933, -47.9261), cap("Abaetetuba", -1.7203, -48.8803), cap("Cametá", -2.2456, -49.4975), cap("Altamira", -3.2033, -52.2064) ] },
  { uf: "PB", name: "Paraíba", capital: "João Pessoa", lat: -7.1195, lng: -34.845, cities: [
    cap("João Pessoa", -7.1195, -34.845), cap("Campina Grande", -7.2306, -35.8811), cap("Sousa", -6.7592, -38.2281), cap("Patos", -7.0244, -37.2803), cap("Bayeux", -7.125, -34.9289), cap("Santa Rita", -7.1139, -34.9781), cap("Cabedelo", -6.9736, -34.8339), cap("Cajazeiras", -6.8906, -38.5592) ] },
  { uf: "PR", name: "Paraná", capital: "Curitiba", lat: -25.4284, lng: -49.2733, cities: [
    cap("Curitiba", -25.4284, -49.2733), cap("Londrina", -23.3045, -51.1696), cap("Maringá", -23.4205, -51.9333), cap("Ponta Grossa", -25.095, -50.1619), cap("Cascavel", -24.9558, -53.4553), cap("São José dos Pinhais", -25.5347, -49.2064), cap("Foz do Iguaçu", -25.5478, -54.5881), cap("Colombo", -25.2906, -49.2244), cap("Guarapuava", -25.395, -51.4581), cap("Paranaguá", -25.5164, -48.5247) ] },
  { uf: "PE", name: "Pernambuco", capital: "Recife", lat: -8.0476, lng: -34.877, cities: [
    cap("Recife", -8.0476, -34.877), cap("Jaboatão dos Guararapes", -8.1131, -35.0147), cap("Olinda", -8.0089, -34.8553), cap("Caruaru", -8.2836, -35.9697), cap("Petrolina", -9.3986, -40.5008), cap("Paulista", -7.9408, -34.8731), cap("Cabo de Santo Agostinho", -8.2847, -35.0333), cap("Garanhuns", -8.8906, -36.4964), cap("Vitória de Santo Antão", -8.1264, -35.2914) ] },
  { uf: "PI", name: "Piauí", capital: "Teresina", lat: -5.0892, lng: -42.8019, cities: [
    cap("Teresina", -5.0892, -42.8019), cap("Parnaíba", -2.905, -41.7761), cap("Picos", -7.0769, -41.4669), cap("Piripiri", -4.2767, -41.7736), cap("Floriano", -6.7667, -43.0225), cap("Campo Maior", -4.8289, -42.1708), cap("Barras", -4.2472, -42.295) ] },
  { uf: "RJ", name: "Rio de Janeiro", capital: "Rio de Janeiro", lat: -22.9068, lng: -43.1729, cities: [
    cap("Rio de Janeiro", -22.9068, -43.1729), cap("São Gonçalo", -22.8269, -43.0539), cap("Duque de Caxias", -22.7856, -43.3053), cap("Nova Iguaçu", -22.7592, -43.4508), cap("Niterói", -22.8833, -43.1036), cap("Campos dos Goytacazes", -21.7547, -41.3244), cap("Belford Roxo", -22.7639, -43.3994), cap("São João de Meriti", -22.8039, -43.3725), cap("Petrópolis", -22.505, -43.1786), cap("Volta Redonda", -22.5231, -44.1042) ] },
  { uf: "RN", name: "Rio Grande do Norte", capital: "Natal", lat: -5.7945, lng: -35.211, cities: [
    cap("Natal", -5.7945, -35.211), cap("Mossoro", -5.1875, -37.3442), cap("Parnamirim", -5.9153, -35.2631), cap("São Gonçalo do Amarante", -5.7944, -35.3281), cap("Macaíba", -5.8567, -35.3547), cap("Caicó", -6.4581, -37.0978), cap("Açu", -5.5764, -36.9117) ] },
  { uf: "RS", name: "Rio Grande do Sul", capital: "Porto Alegre", lat: -30.0346, lng: -51.2177, cities: [
    cap("Porto Alegre", -30.0346, -51.2177), cap("Caxias do Sul", -29.1678, -51.1794), cap("Pelotas", -31.7654, -52.3376), cap("Canoas", -29.9178, -51.1839), cap("Santa Maria", -29.6842, -53.8069), cap("Gravataí", -29.9444, -50.9906), cap("Viamão", -30.0781, -51.0236), cap("Novo Hamburgo", -29.6783, -51.1306), cap("São Leopoldo", -29.76, -51.1472), cap("Rio Grande", -32.035, -52.0986), cap("Alvorada", -29.9922, -51.0806), cap("Passo Fundo", -28.2628, -52.4067) ] },
  { uf: "RO", name: "Rondônia", capital: "Porto Velho", lat: -8.7612, lng: -63.9004, cities: [
    cap("Porto Velho", -8.7612, -63.9004), cap("Ji-Paraná", -10.8853, -61.9511), cap("Ariquemes", -9.9133, -63.0408), cap("Vilhena", -12.7406, -60.1458), cap("Cacoal", -11.4386, -61.4472), cap("Rolim de Moura", -11.7275, -61.7792) ] },
  { uf: "RR", name: "Roraima", capital: "Boa Vista", lat: 2.8235, lng: -60.6758, cities: [
    cap("Boa Vista", 2.8235, -60.6758), cap("Rorainópolis", 0.94, -60.44), cap("Caracaraí", 1.8292, -61.1308), cap("Mucajaí", 2.4392, -60.9122) ] },
  { uf: "SC", name: "Santa Catarina", capital: "Florianópolis", lat: -27.5954, lng: -48.548, cities: [
    cap("Florianópolis", -27.5954, -48.548), cap("Joinville", -26.3044, -48.8487), cap("Blumenau", -26.9194, -49.0661), cap("São José", -27.6122, -48.6353), cap("Chapecó", -27.0964, -52.6183), cap("Criciúma", -28.6775, -49.3697), cap("Itajaí", -26.9078, -48.6619), cap("Lages", -27.8161, -50.3261), cap("Jaraguá do Sul", -26.485, -49.0708), cap("Palhoça", -27.6436, -48.6697) ] },
  { uf: "SP", name: "São Paulo", capital: "São Paulo", lat: -23.5505, lng: -46.6333, cities: [
    cap("São Paulo", -23.5505, -46.6333), cap("Guarulhos", -23.4542, -46.5339), cap("Campinas", -22.9056, -47.0608), cap("São Bernardo do Campo", -23.6939, -46.565), cap("Santo André", -23.6639, -46.5383), cap("Osasco", -23.5325, -46.7917), cap("Sorocaba", -23.5017, -47.4581), cap("Ribeirão Preto", -21.1775, -47.8103), cap("São José dos Campos", -23.1794, -45.8869), cap("Santos", -23.9608, -46.3336), cap("Mauá", -23.6678, -46.4614), cap("São José do Rio Preto", -20.8197, -49.3794), cap("Mogi das Cruzes", -23.5228, -46.1883), cap("Diadema", -23.6861, -46.6228), cap("Jundiaí", -23.1858, -46.8978), cap("Piracicaba", -22.7344, -47.6478), cap("Bauru", -22.3147, -49.0606), cap("Franca", -20.5386, -47.4008) ] },
  { uf: "SE", name: "Sergipe", capital: "Aracaju", lat: -10.9472, lng: -37.0731, cities: [
    cap("Aracaju", -10.9472, -37.0731), cap("Nossa Senhora do Socorro", -10.8542, -37.1269), cap("Lagarto", -10.9142, -37.6653), cap("Itabaiana", -10.6847, -37.4258), cap("São Cristóvão", -11.0122, -37.2064), cap("Estância", -11.2703, -37.4381) ] },
  { uf: "TO", name: "Tocantins", capital: "Palmas", lat: -10.184, lng: -48.334, cities: [
    cap("Palmas", -10.184, -48.334), cap("Araguaína", -7.1908, -48.2072), cap("Gurupi", -11.7292, -49.0686), cap("Porto Nacional", -10.7047, -48.4172), cap("Paraíso do Tocantins", -10.1761, -48.885), cap("Colinas do Tocantins", -8.0564, -48.4753) ] },
];

// Flat list (uf, city, lat, lng) for components that prefer a single array.
export const locations: { uf: string; city: string; lat: number; lng: number }[] =
  BR_STATES.flatMap((s) =>
    s.cities.map((c) => ({ uf: s.uf, city: c.name, lat: c.lat, lng: c.lng }))
  );

export type Location = { uf: string; city: string; lat: number; lng: number };

export const STATES_BY_UF = Object.fromEntries(BR_STATES.map((s) => [s.uf, s]));
export const STATE_UFS = BR_STATES.map((s) => s.uf);

export function findCity(uf: string, name: string): BrCity | undefined {
  return STATES_BY_UF[uf]?.cities.find((c) => c.name === name);
}

export const getCitiesForUF = (uf: string): Location[] =>
  locations.filter((loc) => loc.uf === uf);

export function stateCenter(uf: string): { lat: number; lng: number } {
  const s = STATES_BY_UF[uf];
  return s ? { lat: s.lat, lng: s.lng } : { lat: -14.235, lng: -51.9253 };
}
