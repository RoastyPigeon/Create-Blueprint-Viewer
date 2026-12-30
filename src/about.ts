import project from './project-info.json';

export function installAbout(button:HTMLButtonElement, dialog:HTMLDialogElement){
  const field=(name:string)=>dialog.querySelector<HTMLElement>('[data-about="'+name+'"]')!;
  field('name').textContent=project.name;
  field('author').textContent=project.author;
  for(const [key,label] of [['website','原项目官网'],['repository','原项目仓库'],['afdian','在爱发电支持原作者']] as const){
    const host=field(key);
    if(!project[key]){
      host.hidden=true;
      continue;
    }
    const link=document.createElement('a');
    link.href=project[key];link.textContent=label;link.target='_blank';link.rel='noopener noreferrer';
    host.append(link);
  }
  field('afdian').closest('section')!.hidden=!project.afdian;
  button.onclick=()=>dialog.showModal();
}
