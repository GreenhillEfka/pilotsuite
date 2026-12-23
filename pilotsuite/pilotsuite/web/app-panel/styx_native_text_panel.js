import {createStyxNativeTextClient} from './styx_native_text_client.js';
import {createStyxConversationWorkspace} from './styx_conversation_workspace.js';
import {createStyxProviderDisclosure} from './styx_provider_disclosure.js';

/* The always-visible, local zonal lookup is a sibling, not owned by chat. */
export function mountStyxNativeTextPanel({document,slot,hass,active}){
  if(!slot?.isConnected||!active())return null;
  const isCurrent=()=>slot.isConnected&&active()&&!document.hidden;
  const client=createStyxNativeTextClient({hass,isCurrent});
  if(!client)return null;
  const chatSlot=document.createElement('div');
  let chat=null;
  const removeChat=()=>{chat?.dispose();chat=null;chatSlot.replaceChildren();};
  const disclosure=createStyxProviderDisclosure({document,enabled:true,active:isCurrent,
    check:client.check,onWithdraw:removeChat,onAvailable:catalogue=>{
      removeChat();
      chat=createStyxConversationWorkspace({document,local:document.createElement('div'),standalone:true,
        active:isCurrent,conversation:{...catalogue,send:client.send}});
      chatSlot.replaceChildren(chat.element);
    }});
  slot.append(disclosure.element,chatSlot);
  const visibility=()=>{
    if(!document.hidden)return;
    // Never carry a provider selection/consent or a late answer through a
    // backgrounded view. Already dispatched messages cannot be recalled here.
    client.revoke();disclosure.withdraw('Textanbieter-Auswahl verworfen. Nach Rückkehr erneut prüfen. Bereits gesendete Nachrichten können nicht zurückgerufen werden.');
  };
  document.addEventListener('visibilitychange',visibility);
  return ()=>{document.removeEventListener('visibilitychange',visibility);disclosure.dispose();removeChat();client.dispose();slot.replaceChildren();};
}
