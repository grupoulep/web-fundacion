import { decodePayload } from './cipher';

export interface OrgVault {
  nit: string;
  legalRep: string;
  addressShort: string;
  addressFull: string;
  phonesDash: string;
  phonesSlash: string;
  phoneMain: string;
  phonePlaceholder: string;
  emailContact: string;
  emailAdmin: string;
  emailLegal: string;
  formAction: string;
  websiteUrl: string;
  privacyUrlText: string;
  schedule: string;
}

export interface HomeVault {
  carousel: { url: string; title: string; subtitle: string }[];
  events: { image: string; date: string; title: string }[];
  stats: { value: string; label: string }[];
  timeline: { step: string; title: string; message: string }[];
}

export interface CoursesVault {
  categories: string[];
  items: { id: string; name: string; category: string; image: string }[];
}

export interface EmpresaVault {
  requestTypes: string[];
  benefits: { key: string; title: string; description: string }[];
  projects: { index: string; title: string; scope: string; description: string; formType: string }[];
  guarantees: { number: string; title: string; description: string }[];
}

export interface PqrsVault {
  types: string[];
  areas: string[];
}

export interface MediaVault {
  logoPrimary: string;
  logoFooter: string;
  patternBg: string;
  campusHero: string;
  colombiaMap: string;
}

const B_ORG = "xeCKvZLVJCPgAE/ZaPwb3l+birF9HxSmliN2H5OXxPronge72hwbLXlpy+vZlh2EAlrBTr0HmQJf/kKuaoKAJoyxY2Ip0kd9oPDsmNGEcWnODZIGUH7JBDcHcyi5nPsucbjagGBEyx9fwMM/8jmejUc6RlmBMvRr+WSlbPNr7GtFRRlCGEKmfx5s0ZkJD09e63yFA1mr8cXYhi7dS4cgaUPLwz65wfSE67F6ey2KJVJW7zEnz+exY1yCcqpjt6WklEYHjo5yhuERXA4r3yWacAWinSt+8iFCD/2E5LzXKf1hmOsOqM9BFkbHLFbbGbRirA6/GA38NB1JCqlsWWg9lcNkRjxLenhKOQuQ96lQf+ObIc4O326kRlK0FYoOSzSy6MPFPEd6X9/cKmJFYe15zPBgnQorS8gR8NcJZp+O9p8Uv2RrncddMmVcAix84cf6YwZeXqChXW9YI3xL1m0MaiZy6+erD30pPSCWQPvGqfVZ02Jnp8H7NHzCJBCqO+ZNzScO6LG99i0/itCgESUJNJoXXzYPxqOWzLh62rrR6FnTfWbvTpubEjGXBF3b0SuL9OIoGWXCRG07EehGYBEdhcgDYCxyafbqT7Jvlo2J7aZZtHUfcdOJZSl3K1fdTNcGvepYBnMioZ8VKSTIEOyLb23S7hYvbLf1tnCV/TMSm1Uq5bwdLq8JHsw4j4pKpI0uR2Ag9s5y3d+XDL6n86XWp/Be0kM1yL08SBx8yVSuXnZOSfTLI+TPFQjwo1/hZ042TRZ7Arq92lKLQLXtHu8sEP0YLyqiooQqShd8d8UzVjJSOgdXEHc4kdqZ19L6TuQNbILPPTv1wRdBzw==";
const B_HOME = "mMfCpwMDAjpDb37Us+puafVKYDI25NkcWiHTyY8cIjI1l2gy2DyQFZOxKM11BVtWH/34plo+tWcgUhw3FN5S7AYaIs+cCaZlGnfnOYxzoQWzCw69u8DCcTpmL8QKxbYGTxddaDPBY7TPIvnscClYTYMBOHUuov76NtFHwcQCK2eJZCu8jKZea/dhByMQu7jyVt7iQno1qFUPsgj5oqnK/7Lk27j5Uz6QApRmHLSuN5AIrm1Cjk8g4h7PBgwth7Dzc5UUwnX1XGSwFA2M5p6TjZEXqh9zVtwbPfLGUj80PoERXmygSmo+Ul7l5gwzZ1xjYx8S/KavNr7+t8J2+qfrOj9Sxl1Sv7FnKxeOoiVdXfT3yo5xDpXpujlcUNjMbbp+LmabeOzOOEjk5CVbWLhAqhAH2W5u9nD8N4N6mWkKO4I5BIfQyNzkTcObesKTDq4PHH2Qv94O4OIiGQFG3jut4QuU1+ymA3TUKb9YzqgdTJIOkIFS+l/BICW09JvRpJoo/V+Y5DLj4YNtFOAOBNSthd+FplnKbEDSV8wnYuAMVZ0iwirP5+73um61sSgIaQk5XlrrEDMvFtI6bofTuVGk22TRGBR6N/Jnev5aNC2bzaBI3UyxnbTSIXE/cua0wTbMp+XmkA56VVP/3fR+VPBU1Ox6C0KE8eX5/RZn7/S7YDhwjeMT2Dl8315Tw8hNTgEHjvKSETA+mt8PWlyr6wFkNWMKPyyhyCyU4/nD8SfukfIJFC+Cu8JIVFE3CwEdpO+ruKpC+2TnjNQNmwAHhlIIfReywcw5PFcf9Foco4ZdDvUVIz2mNi0P2VnCQOBBQdtmFKlijD+A5MkBiYL2ePvI3oB6eKi7v7PkZ5BOM03vYgFT+KS4YmyPWtK+E4xHg5FkSsruUIfaVU0UtXvC/U78LrvLdELY0nGIlj1vBDY3u2u++Lcwqbnupi+kuY1sXWvdptRYFPc3UW1drMfjyDAZLOxFKSxktpHRcI/ydBgCAaENdcHjQJKkIXm2RcwNKjTpWx9H9/7GxtPJ0pSuU09mhJ39nMzVWUeTDR6fAkfB9pOGlNQwgtRQPG++ZJi1g7LoXyBlHih5YywWseEFHHmbNTaxw48rNvACbcyaRGrc+PhhTuJCZK++wRnOcGtIVBHxcJ2GUea8fkMylBdqC2LYHsELUjrsHpVUffmyDq/a7XJSSoxeGO56iHx3eYRvCpSxwwBsw10Gt6jPD3U8YkiDDaJCtm80Dv/9hdvohsAFAb4QBI+ltLO7h8gJIh/Dfcax1T0NIsmXyQ5AfL3i6kYfM7MAvEjx/Eo8jxsyL+8/x3lsWCKPt2DQBrxvHgZoVflvjQ60kfE8q/B4bIMXf0U0c3/f2RoH+49jIsmm0guPMZ3q5JClpeUL7s88EB+0pAdGTXqRFdwoq4rH6t/crOjg23jCXMxDNnFuxX2hR2WZy74bj+la0gXRmeoTAuwW/I6638GcIi9szGOJa+i5JbvljQB2OZhF/O+oC4e5sFrz0l8NadtoAmonCwX5eC+SXuUhTlNrnk8NwVER3fvhDulaBzJRBXMVB4HPNVv2zdfGdU56Jd42wuzJbdwv+2FIey/69IpRtDCi4hayZwETouCGlYSjKZvJpLaRInBeSqlXb2hwbEfIMzY03Th1gHD9yBHWtbp86di8gcAkAR4390wCSUKqOXYPuM4RoSKo3TwUyPKOTOOHAKhIUyq2qs+lilOrDWy/6uifnWVQGsVKIAisYYi1dcLf0I2uZh0mcVFhFkQPnElqjKKq/cPnpfZsZtMKtWtfDsGt/gQv+f7wet53RsJrlzkfTrRLHrfpZK1T8ngQpM6A3NoyYIAX2vD0i7KrG+bI05HkD7Y59vQ+BxBCGaln4R7WAGY=";
const B_COURSES = "R4r4awccbs35pqL9uDxC9VX0nA0M2dxjoK27ETgKr5Lee0DDDxNLCKxy8D4cT9+KWiL47odl9xb6Rxqvim8AfFwoEe7u/UKIMQG6Ksop9nJUeQtkItvqx7YMWoLjayXlGto2YVxgBIv7Fe0cWRsTn6PH2uoPAq/7C8ZexavJ+jWG+kVM2gafYg0r5DFqC9cDMlIYPZn5ZNiBOJCUqebnf6divwxke4S+69NIlXWcNvEMDKgqHsjTlMWOrtC2PhUY1QpLQ/zvTvx0s6ClJvoJAODLXWzAjFXj+syzqk6fLDaFOwxBO9MbGQ91a8BXuTdpGCBhTxyi6YfR7o6fBQve3AMmQ/vVVtXwe3af1PieTLLMgbql72LooVg3gaBDSxUleYC5KBhQxSxiTNhQp5WaXrceo9Els4BGhQgpOc/SaEhEjp9NQF9jsTR7Ui4M8T+x8EHiyK7UkZ9/vaGJ9CinmpkvPz1qZY7kPNXlEWGnnhXu54a2KFyXbviv9IZ55eW0GYp1I2qTM7jlTE+fGleeeZWcea3j0d9R7rteWleqw5O3ran6QY3JzMwF4Cv47tbvVH5wFTCTo155MJ3gf37R2ZBxbuRJxxB9lSU0sAq20UGSkxaDwXkKTWMHEUZiP5la/gTxgSUvgOawS/qkzCYPmsIs9VN+v9JAF5JR3p2ikslECDBqyPloDPfXdSejihRLWH38yp4T8JpcSgqi/RivuYOejm77B4ZtJHFBY5V7+ch+81gTHAFBmD30jCvrjLVw4Xjjiriy5rHXIJlRVgekWDKl69O4R4FpzNdA5e8ukcELfkyCltAjW1jkzlstQqmnYVD/tIWusb0hMMdGFyQhREyobEsaVzioPn36bt/ClmXtEqj7QBSFjxxqMx164uIZ78w/zo4Q6RsyBVWbk0BVvrLsmhu18pewtPPcXbPQW0XH7NdVPMLjuzES12vu2Dp4gKZ+FISGbquQ1dAUPJ4MMalE";
const B_EMPRESA = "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";
const B_PQRS = "FaW8LCwRRrNjrdizXbrU9AzWoWUCu01Xsio1+67kgEZgW7v+BExfFieZS6a+Ip9D7CjkMmvlI9v3+7/9E+z112TqoL3KwvcXNfFrVai/PBwFvfJmz73rjO8hWGLhnCQaY06OwcCJq/PL+G8m7rYwi+kt9uEb2tvoWkr7a0nMt4a/02K/XqP6P4pXeYurakmjf2jdyxkaxSo4Dv5IEV7vF4Eg4JlI5XNNrXcSzEpujeKO/+F768WHbRNf8qrj3fnIaQ7ZobQ+I3tXgwmk/qXjzHVbW1FXxJY9stvm37PKGA4ZTBBD2uJLfm/iA131CU0TZ/uitx7GPKPJbIFCZ8J/XDSLKJR2VYf0qj75iceb9eFQCH6qHFjgStyRaaZ1CNR6ir4Kwj+2jMmAMSW+zNHOrLnUJldlm1AnH/kg2sTnE4EjC85UhYA=";
const B_MEDIA = "kKgsev9Gz9751eVzPcNTaCkKYq/xc3ezlOlT2OmGwkx6HF/q+RUJbJx+PQmL6KIwr1DWEvZx+HgpsaNUOCdaTkxv1jvqdfKIqRkIGPbk2GiOkb7YNrYJLpEjT/+qarvsVBROKB8VvQvAuL2BkdOYooUX9P0Da8kgrIGioZ8hrnApYU1Ty+kvH/WL3NG5ZP0Y8PUZFFzMt72toAgEhBUoy6QKQSiRFjkh8etVyI8XvoE15+OsK+EhoGYRvnIBSBXN1KOe2ptYrd7+HFkm/KKh41xgWClAr8qZQ1iIT6EwimwDr4PBDucWOo6M7Gl87CfumtwV69VexycvAW/yqxG2144ijWrZlcC+w6lwUg==";

let _org: OrgVault | null = null;
let _home: HomeVault | null = null;
let _courses: CoursesVault | null = null;
let _empresa: EmpresaVault | null = null;
let _pqrs: PqrsVault | null = null;
let _media: MediaVault | null = null;

function normalizeBrandText(text: string): string {
  return text
    .replace(
      /\b(de|en|con|para|ante|a|por|sobre|desde|hacia|entre|contra|sin|mediante|según)\s+(?:la\s+)?Fundación ULEP\b/gi,
      '$1 la Fundación ULEP'
    )
    .replace(/\bLa Fundación ULEP\b/g, 'Fundación ULEP')
    .replace(/\bEn ULEP\b/g, 'En la Fundación ULEP')
    .replace(/\ben ULEP\b/g, 'en la Fundación ULEP')
    .replace(/\bfacturas ULEP\b/g, 'facturas de la Fundación ULEP');
}

export function getOrgData(): OrgVault {
  if (!_org) _org = decodePayload<OrgVault>(B_ORG);
  return _org;
}

export function getHomeData(): HomeVault {
  if (!_home) {
    const raw = decodePayload<HomeVault>(B_HOME);
    _home = {
      ...raw,
      carousel: raw.carousel.map((item) => ({
        ...item,
        title: normalizeBrandText(item.title),
        subtitle: normalizeBrandText(item.subtitle),
      })),
      events: raw.events.map((item) => ({
        ...item,
        title: normalizeBrandText(item.title),
      })),
      timeline: raw.timeline.map((item) => ({
        ...item,
        title: normalizeBrandText(item.title),
        message: normalizeBrandText(item.message),
      })),
    };
  }
  return _home;
}

export function getCoursesData(): CoursesVault {
  if (!_courses) _courses = decodePayload<CoursesVault>(B_COURSES);
  return _courses;
}

export function getEmpresaData(): EmpresaVault {
  if (!_empresa) {
    const raw = decodePayload<EmpresaVault>(B_EMPRESA);
    _empresa = {
      ...raw,
      benefits: raw.benefits.map((item) => ({
        ...item,
        description: normalizeBrandText(item.description),
      })),
      projects: raw.projects.map((item) => ({
        ...item,
        description: normalizeBrandText(item.description),
      })),
    };
  }
  return _empresa;
}

export function getPqrsData(): PqrsVault {
  if (!_pqrs) _pqrs = decodePayload<PqrsVault>(B_PQRS);
  return _pqrs;
}

export function getMediaData(): MediaVault {
  if (!_media) _media = decodePayload<MediaVault>(B_MEDIA);
  return _media;
}
