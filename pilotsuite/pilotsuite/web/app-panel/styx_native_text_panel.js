import {createStyxNativeTextClient} from './styx_native_text_client.js';
import {createStyxConversationWorkspace} from './styx_conversation_workspace.js';
import {createStyxProviderDisclosure} from './styx_provider_disclosure.js';

/* The always-visible, local zonal lookup is a sibling, not owned by chat. */
export function mountStyxNativeTextPanel({document,slot,hass,active}){
  if(!slot?.isConnected||!active())return null;
  const isCurrent=()=>slot.isConnected&&active();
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
  return ()=>{disclosure.dispose();removeChat();client.dispose();slot.replaceChildren();};
}
