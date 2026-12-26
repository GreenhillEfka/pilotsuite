/* One inert stock custom element for an explicitly retired workspace route.
 * No HA authority retained, navigation, provider, storage or control. */
class NativeWorkspaceRetired extends HTMLElement {
  set hass(_value){}
  set panel(_value){}
  set route(_value){}
  set narrow(_value){}
  connectedCallback(){
    const notice=this.ownerDocument.createElement('p');
    notice.setAttribute('role','status');
    notice.textContent='PilotSuite ist deaktiviert. Die native Ansicht wird beim nächsten Home-Assistant-Neustart entfernt.';
    this.replaceChildren(notice);
  }
}
if(!customElements.get('ps-native-workspace-retired'))customElements.define('ps-native-workspace-retired',NativeWorkspaceRetired);
