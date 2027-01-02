/**
 * Ordinary clean domain package-layout registrar.
 * Uses exactly the existing independently reviewed synthetic tests.
 * No official CI/gate changes, real App mount, network or HA.
 * Run from this actual canonical test file; all production imports are the
 * same existing app's web modules, not fixture copies.
 */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import * as Z from '../../pilotsuite/web/zone-role-reference.mjs';
import {projectRuleFlow} from '../../pilotsuite/web/passive_rule_flow.mjs';
import {projectModuleParameters} from '../../pilotsuite/web/module_parameter_display.mjs';
import {renderModuleDetail} from '../../pilotsuite/web/module-detail-renderer.mjs';
import * as composer from '../../pilotsuite/web/zone-module-composition.mjs';
import {attachW08LearningResult} from '../../pilotsuite/web/w08-learning-attachment.mjs';
import {projectHouseState} from '../../pilotsuite/web/house-state-overview.mjs';
import {projectTemplateOffer} from '../../pilotsuite/web/template_offer.mjs';
import {projectStyxModuleContext} from '../../pilotsuite/web/styx-module-context.mjs';
import {projectMeasurementHistory} from '../../pilotsuite/web/measurement-history-projection.mjs';
import * as host from '../../pilotsuite/web/native-zone-snapshot.mjs';
import {mountZoneModulePane} from '../../pilotsuite/web/zone-module-pane-mount.mjs';
import {createZoneModuleViewLifecycle,createSelectedStockPaneLifecycle} from '../../pilotsuite/web/zone-module-view-lifecycle.mjs';
import {composeAppReadView} from '../../pilotsuite/web/app-read-view.mjs';
import {projectZoneNativeInventory,nativeReportedStateStatus} from '../../pilotsuite/web/zone-native-inventory.mjs';
import {projectModuleParameterDraft} from '../../pilotsuite/web/module-parameter-draft.mjs';
import {renderRuleFlowGraph} from '../../pilotsuite/web/rule-flow-visual.mjs';
import {projectZoneDeviceInventory} from '../../pilotsuite/web/zone-device-inventory.mjs';
import {projectBrainScene} from '../../pilotsuite/web/brain-scene-bridge.mjs';
import {composeAppReadView as composeAppReadViewV1} from './fixtures/app-read-view-v1.mjs';
import {registerZoneRoleReferenceTests} from './zone-role-reference.test.mjs';
import {registerRuleFlowTests} from './test_passive_rule_flow.mjs';
import {registerModuleParameterTests} from './test_module_parameter_display.mjs';
import {registerModuleDetailTests, registerSharedModuleIntegrationTest, registerW08ModuleLearningIntegrationTest, moduleDetailDomTestTools} from './module-detail-renderer.integration.test.mjs';
import {registerRuleFlowCompositionTest} from './module-detail-rule-flow-composition.test.mjs';
import {registerZoneModuleCompositionTest} from './zone-module-composition.test.mjs';
import {registerGraphV3ComposerRebindTests} from './graph-v3-composer-repin.test.mjs';
import {registerW08AttachmentTests} from './w08-learning-attachment.test.mjs';
import {registerHouseStateTests} from './test-house-state-overview.mjs';
import {registerTemplateOfferTests} from './test_template_offer.mjs';
import {registerStyxContextTests} from './styx-module-context.test.mjs';
import {registerMeasurementHistoryTests} from './test-measurement-history-projection.mjs';
import {registerNativeZoneTests} from './native-zone-snapshot.test.mjs';
import {registerModulePaneMountTests, registerMountOwnKeyRegressionTests} from './zone-module-pane-mount.test.mjs';
import {registerZoneModuleViewLifecycleTests} from './zone-module-view-lifecycle.test.mjs';
import {registerAppReadViewTests} from './app-read-view.test.mjs';
import {registerZoneNativeInventoryTests} from './test-zone-native-inventory.mjs';
import {registerModuleParameterDraftTests} from './module-parameter-draft.test.mjs';
import {registerRuleFlowGraphTests} from './rule-flow-visual.test.mjs';
import {registerZoneDeviceInventoryTests} from './zone-device-inventory.test.mjs';
import {registerActualSceneAppTests,makeSceneLayout} from './brain-scene-bridge.test.mjs';
import {registerIndependentSceneCheck} from './independent-brain-scene-v2.test.mjs';
import {makeFactory as makeBrainAppFixtureFactory} from './fixtures/brain-scene-app-fixture.mjs';
import {registerRegistryCallerFixtureTests} from './registry-shaped-caller-fixture.test.mjs';
import {registerIndependentRegistryCallerChecks} from './independent-registry-caller.test.mjs';
import {compileFunction} from 'node:vm';
import {renderHouseOverview} from '../../pilotsuite/web/house-overview-renderer.mjs';
import {planSelectedZoneLayout} from '../../pilotsuite/web/selected-zone-layout-preview.mjs';
import {assembleSelectedZonePane} from '../../pilotsuite/web/selected-zone-pane-assembly.mjs';
import {prepareStockZoneHostInput} from '../../pilotsuite/web/stock-zone-host-input.mjs';
import {renderZoneDeviceInventory} from '../../pilotsuite/web/zone-device-inventory-visual.mjs';
import {renderZoneDeviceInventory as renderZoneDeviceInventoryV1Comparator} from './fixtures/zone-device-inventory-visual-v1.mjs';
import {registerHouseOverviewTests} from './house-overview-renderer-rendererv4-shim.test.mjs';
import {registerHousePresenceConsistencyTests} from './house-overview-presence-consistency.test.mjs';
import {runIndependentHouseOverview} from './independent-house-overview.test.mjs';
import {runPresenceGuardV2} from './independent-house-overview-v2-guard.test.mjs';
import {registerSelectedZoneLayoutTests} from './selected-zone-layout-preview.test.mjs';
import {registerIndependentSelectedZoneLayout} from './independent-selected-zone-layout.test.mjs';
import {registerSelectedZonePaneAssemblyTests} from './selected-zone-pane-assembly.test.mjs';
import {checkAssembly} from './independent-pane-oracle.test.mjs';
import {registerStockHostInputTests} from './stock-zone-host-input.test.mjs';
import {registerIndependentStockHostInput} from './independent-stock-zone-host-input.test.mjs';
import {registerDeviceInventoryVisualTests,hostileLabel,hostileTarget} from './zone-device-inventory-visual.test.mjs';
import {createInventoryFactory} from './fixtures/device-inventory-fixture-factory.mjs';
import {registerVisualNarrowCorrectionTests} from './zone-device-inventory-visual-narrow-v2.test.mjs';
import {runIndependentDeviceVisual} from './independent-device-visual.test.mjs';
import {registerIndependentVisualV2Tests} from './independent-device-visual-v2.test.mjs';
import {registerW04CallerFixtureTests} from './w04-shared-caller-fixture.test.mjs';
import {checkW04} from './independent-w04-oracle.mjs';
import {prepareStockScopeAliases} from '../../pilotsuite/web/stock-scope-aliases.mjs';
import {stockReportValueCorresponds} from '../../pilotsuite/web/stock-report-value-correspondence.mjs';
import {prepareSelectedZoneDeviceContent} from '../../pilotsuite/web/selected-zone-device-content.mjs';
import {composeSelectedStockZonePane} from '../../pilotsuite/web/stock-selected-zone-pane.mjs';
import {projectNativeHelperMetadata} from '../../pilotsuite/web/native-helper-metadata.mjs';
import {renderNativeHelperMetadata} from '../../pilotsuite/web/native-helper-metadata-visual.mjs';
import {composeSelectedStockZonePane as stockSelectedV1Comparator} from './fixtures/stock-selected-zone-pane-v1.mjs';
import {composeSelectedStockZonePane as stockSelectedV2Comparator} from './fixtures/stock-selected-zone-pane-v2.mjs';
import {registerStockScopeAliasTests} from './stock-scope-aliases.test.mjs';
import {registerIndependentScopeAliasTests} from './independent-stock-scope-aliases.test.mjs';
import {registerSelectedDeviceContentTests} from './selected-zone-device-content.test.mjs';
import {registerStockSelectedVerticalTests} from './stock-selected-zone-pane.test.mjs';
import {registerSharedFormatterCorrespondenceTests} from './stock-report-value-correspondence.test.mjs';
import {registerOptionalDevicesVerticalTests} from './optional-devices-vertical.test.mjs';
import {registerNativeHelperMetadataTests} from './native-helper-metadata.test.mjs';
import {registerIndependentNativeHelperTests} from './independent-native-helper-metadata.test.mjs';
import {registerNativeHelperMetadataVisualTests} from './native-helper-metadata-visual.test.mjs';
import {registerIndependentNativeHelperVisual} from './independent-native-helper-visual.test.mjs';
import {registerIndependent as registerIndependentOptionalDevices} from './independent-optional-devices-vertical-v3.test.mjs';

// Current anchor/helper successor registrations and exact historical test-only comparators.
import {appendNativeHelperMetadataToModuleCard} from '../../pilotsuite/web/native-helper-module-card.mjs';
import * as oldW02V2 from './fixtures/anchor-legacy-v2/zone-role-reference.mjs';
import {projectNativeZoneSnapshot as oldHostV1} from './fixtures/anchor-legacy-v2/native-zone-snapshot.mjs';
import {composeProjectedZoneModuleView as oldComposeV4} from './fixtures/anchor-legacy-v2/zone-module-composition.mjs';
import {projectZoneNativeInventory as oldNativeInventoryV1} from './fixtures/anchor-legacy-v2/zone-native-inventory.mjs';
import {composeAppReadView as oldAppV2} from './fixtures/anchor-legacy-v2/app-read-view.mjs';
import {projectHouseState as oldHouseV2} from './fixtures/anchor-legacy-v2/house-state-overview.mjs';
import {projectMeasurementHistory as oldHistoryV1} from './fixtures/anchor-legacy-v2/measurement-history-projection.mjs';
import {projectStyxModuleContext as oldStyxV1} from './fixtures/anchor-legacy-v2/styx-module-context.mjs';
import {projectZoneDeviceInventory as oldDeviceInventoryV1} from './fixtures/anchor-legacy-v2/zone-device-inventory.mjs';
import {renderHouseOverview as oldHouseOverviewV2} from './fixtures/anchor-legacy-v2/house-overview-renderer.mjs';
import * as oldW02V3 from './fixtures/anchor-core-v3/zone-role-reference.mjs';
import {projectNativeZoneSnapshot as hostV3TestComparator} from './fixtures/anchor-core-v3/native-zone-snapshot.mjs';
import {composeSelectedStockZonePane as stockSelectedV3Comparator} from './fixtures/stock-selected-zone-pane-v3.mjs';
import {composeSelectedStockZonePane as stockSelectedV4Comparator} from './fixtures/stock-selected-zone-pane-v4.mjs';
import {composeSelectedStockZonePane as stockSelectedV5Comparator} from './fixtures/stock-selected-zone-pane-v5.mjs';
import {registerPresenceAnchorCoreTests} from './presence-anchor-core.test.mjs';
import {registerIndependentAnchorCore} from './independent-presence-anchor-core.test.mjs';
import {registerCanonicalAnchorResolverV4Tests} from './canonical-anchor-resolver-v4.test.mjs';
import {registerAnchorConsumerTests} from './anchor-consumers.test.mjs';
import {registerAnchorAppIntegration} from './anchor-app-integration.test.mjs';
import {registerIndependentAnchorApp} from './independent-anchor-app-integration.test.mjs';
import {registerNativeAnchorConsumersTests, registerNativeAnchorHouseOverviewTests} from './native-anchor-consumer.test.mjs';
import {registerIndependentAnchorDirectConsumers} from './independent-native-anchor-direct-consumers.test.mjs';
import {registerIndependentHouseAnchorOverview} from './independent-house-anchor-overview.test.mjs';
import {registerPresenceAnchorReaderCompatibility} from './presence-anchor-readers-compatibility.test.mjs';
import {registerIndependentReaderCompatibility} from './independent-reader-compatibility.test.mjs';
import {registerNativeHelperModuleCardIntegrationTests} from './native-helper-module-card.test.mjs';
import {registerIndependentHelperCard} from './independent-native-helper-module-card.test.mjs';
import {registerScopeAliasVerticalTests} from './scope-alias-vertical.test.mjs';
import {registerIndependentAlias} from './independent-scope-alias-vertical-v4.test.mjs';
import {registerNativeHelperVerticalTests} from './native-helper-vertical.test.mjs';
import {registerIndependentHelperPaneV5Tests} from './independent-native-helper-vertical-v5.test.mjs';
import {registerNativeAnchorVerticalTests} from './presence-anchor-vertical.test.mjs';
import {registerIndependentSelectedAnchorV6} from './independent-selected-anchor-v6.test.mjs';

// Current passive source-provenance handoff and original V7 comparisons, tests only.
import {prepareStockZoneHostInput as stockHostV1Comparator} from './fixtures/native-observation-v7/stock-zone-host-input.mjs';
import {composeSelectedStockZonePane as stockSelectedV6Comparator} from './fixtures/native-observation-v7/stock-selected-zone-pane.mjs';
import {prepareSelectedZoneDeviceContent as deviceContentV2Comparator} from './fixtures/native-observation-v7/selected-zone-device-content.mjs';
import {registerNativeObservationHandoffTests} from './native-observation-handoff.test.mjs';
import {registerIndependentObservationHandoff} from './independent-observation-handoff.test.mjs';

import {registerVoluntaryHouseProfileTests} from './house-profile-selection.test.mjs';
import {registerIndependentHouseProfile} from './independent-house-profile.test.mjs';
import {registerStyxDocumentReferenceTests} from './styx-document-reference.test.mjs';
import {registerIndependentStyxDocumentProvenance} from './independent-styx-document-provenance.test.mjs';
import {registerCameraPreviewMetadataTests,registerCameraPreviewLegacyEquivalence} from './camera-preview-metadata.test.mjs';
import {registerIndependentCameraReview} from './independent-camera-review.test.mjs';
import {registerNativeScriptInventoryTests} from './native-script-inventory.test.mjs';
import {registerScriptReportCoherenceTests} from './script-report-coherence.test.mjs';
import {registerSelectedStockPaneLifecycleTests} from './selected-stock-pane-lifecycle.test.mjs';
import {registerScriptScopeCoherenceTests} from './script-scope-coherence.test.mjs';
import {registerIndependentScriptV2} from './independent-script-v2.test.mjs';
import {registerIndependentSelectedStockPaneLifecycle} from './independent-selected-stock-pane-lifecycle.test.mjs';
import {registerCombinedAppOptionsTests} from './combined-app-options.test.mjs';
import {registerIndependentCombinedAppHouseContextTests} from './combined-app-house-context.independent.test.mjs';
import {registerSelectedPaneAppRequestsTests} from './selected-pane-app-requests.test.mjs';
import {registerCombinedSelectedPaneIntegrationTests} from './combined-selected-pane-integration.test.mjs';
import {registerIndependentSelectedAppRequests} from './independent-apprequests.test.mjs';
import {registerIndependentSelectedStockAppRequests} from './independent-selected-stock-apprequests.test.mjs';
import {projectHouseState as priorHouseV8} from './fixtures/f1-v8/house-state-overview.mjs';
import {renderHouseOverview as priorOverviewV8} from './fixtures/f1-v8/house-overview-renderer.mjs';
import {projectZoneDeviceInventory as priorDeviceInventoryV8} from './fixtures/f1-v8/zone-device-inventory.mjs';
import {renderZoneDeviceInventory as priorDeviceVisualV8} from './fixtures/f1-v8/zone-device-inventory-visual.mjs';
import {projectZoneNativeInventory as priorNativeInventoryV8} from './fixtures/f1-v8/zone-native-inventory.mjs';
import {projectStyxModuleContext as priorStyxV8} from './fixtures/f1-v8/styx-module-context.mjs';
import {composeAppReadView as priorAppV8} from './fixtures/f1-v8/app-read-view.mjs';
import {prepareSelectedZoneDeviceContent as priorDeviceContentV8} from './fixtures/f1-v8/selected-zone-device-content.mjs';
import {renderHouseOverview as priorScriptV1Overview} from './fixtures/f1-script-v1/house-overview-renderer.mjs';
import {renderHouseOverview as priorScriptV2Overview} from './fixtures/f1-script-v2/house-overview-renderer.mjs';
import {renderHouseOverview as priorScriptV3Overview} from './fixtures/f1-script-v3/house-overview-renderer.mjs';
import {composeAppReadView as priorScriptV3App} from './fixtures/f1-script-v3/app-read-view.mjs';
import {composeSelectedStockZonePane as priorStockPaneV7} from './fixtures/f1-stock-v7/stock-selected-zone-pane.mjs';

import {registerDeviceMiniHistoryTests} from './device-mini-history.test.mjs';
import {registerSelectedDeviceHistoryBindingTests} from './selected-device-history-binding.test.mjs';
import {registerIndependentDeviceMiniHistory} from './independent-device-mini-history.test.mjs';
import {registerIndependentSelectedMiniHistory} from './independent-mini-history.test.mjs';
import {renderZoneDeviceInventory as priorMiniHistoryV9Visual} from './fixtures/mini-history-v9/zone-device-inventory-visual.mjs';
import {composeSelectedStockZonePane as exactV9SelectedTestComparator} from './fixtures/mini-history-v9/stock-selected-zone-pane.mjs';

import {appendSelectedModuleTemplateOffers} from '../../pilotsuite/web/module-template-offer-card.mjs';
import {registerModuleTemplateOfferCardTests} from './module-template-offer-card.test.mjs';
import {registerIndependentN3CardTests} from './independent-n3-template-card.test.mjs';
import {registerModuleParameterDraftPreviewTests} from './module-parameter-draft-preview.test.mjs';
import {registerIndependentN4DraftView} from './independent-n4-draft-view.test.mjs';
import {registerStyxExistingAppEvidenceTests} from './styx-existing-app-evidence.test.mjs';
import {registerIndependentStyxCrossContext} from './independent-styx-cross-context.test.mjs';
import {composeSelectedStockZonePane as exactV10SelectedTemplateOfferComparator} from './fixtures/template-offer-v10/stock-selected-zone-pane.mjs';
import {composeSelectedStockZonePane as exactV10WholeSelectedComparator} from './fixtures/f1-v10/stock-selected-zone-pane.mjs';
import {composeProjectedZoneModuleView as exactV10ComposerComparator} from './fixtures/f1-v10/zone-module-composition.mjs';
import {renderModuleDetail as exactV10RendererComparator} from './fixtures/f1-v10/module-detail-renderer.mjs';
import {composeAppReadView as exactV10AppComparator} from './fixtures/f1-v10/app-read-view.mjs';
import {composeSelectedStockZonePane as exactV10N3PriorN4Comparator} from './fixtures/f1-v10/stock-selected-zone-pane-with-n3.mjs';
import {registerIndependentN3N4W09Cross} from './independent-combined-cross.test.mjs';
import {registerAreaRoomMeasurementTests} from './area-room-measurement-reference.test.mjs';
import {projectNativeZoneSnapshot as areaV11OldHost} from './fixtures/area-v11/native-zone-snapshot.mjs';
import {composeProjectedZoneModuleView as areaV11OldCompose} from './fixtures/area-v11/zone-module-composition.mjs';
import {composeAppReadView as areaV11OldApp} from './fixtures/area-v11/app-read-view.mjs';
import {renderHouseOverview as areaV11OldOverview} from './fixtures/area-v11/house-overview-renderer.mjs';
import {projectZoneDeviceInventory as areaV11OldInventory} from './fixtures/area-v11/zone-device-inventory.mjs';
import {projectMeasurementHistory as areaV11OldHistory} from './fixtures/area-v11/measurement-history-projection.mjs';
import {projectZoneNativeInventory as areaV11OldNativeInventory} from './fixtures/area-v11/zone-native-inventory.mjs';
import {composeSelectedStockZonePane as areaV11OldVertical} from './fixtures/area-v11/stock-selected-zone-pane.mjs';
import {registerAreaRoomIdentityConsistencyTests} from './area-room-identity-consistency.test.mjs';
import {projectNativeZoneSnapshot as areaV1OldHost} from './fixtures/area-v1/native-zone-snapshot.mjs';
import {resolveAreaMeasurementReferences as areaV1OldResolve} from './fixtures/area-v1/zone-role-reference.mjs';
import {registerIndependentAreaReferenceOracleTests} from './independent-area-reference-oracle.test.mjs';
import {registerProgressiveModuleDetailTests} from './progressive-module-detail.test.mjs';
import {registerIndependentProgressiveModuleIntegration} from './independent-progressive-module-integration.test.mjs';
import {registerDevicePresentationTests} from './device-grouped-presentation.test.mjs';
import {registerHouseOverviewCompactDesignTests} from './house-overview-compact-design.test.mjs';
import {registerIndependentCompactHouse} from './independent-house-compact.test.mjs';
import {renderModuleDetail as designV12OldModule} from './fixtures/design-v12/module-detail-renderer.mjs';
import {renderZoneDeviceInventory as designV12OldDevice} from './fixtures/design-v12/zone-device-inventory-visual.mjs';
import {renderHouseOverview as designV12OldHouse} from './fixtures/design-v12/house-overview-renderer.mjs';
import {registerIndependentDeviceGroupedPresentation} from './independent-device-grouped-presentation.test.mjs';
import {renderZoneDeviceInventory as designV13OldDevice} from './fixtures/design-v13/zone-device-inventory-visual.mjs';
import {composeSelectedStockZonePane as designV13OldStockPane} from './fixtures/design-v13/stock-selected-zone-pane.mjs';
import {renderModuleDetail as designV13OldModule} from './fixtures/design-v13/module-detail-renderer.mjs';
import {renderNativeHelperMetadata as designV13OldHelper} from './fixtures/design-v13/native-helper-metadata-visual.mjs';
import {registerSharedMembershipBadgeTests} from './shared-zone-device-membership-badge.test.mjs';
import {registerParameterDisclosureIdentityTests} from './parameter-disclosure-identity.test.mjs';
import {mountPilotSuitePresentation} from '../../pilotsuite/web/passive-presentation-entry.mjs';
import {registerPassivePresentationEntryTests} from './passive-presentation-entry.test.mjs';
import test from 'node:test';
import * as semanticBrainMesh from '../../pilotsuite/web/brain-semantic-mesh.mjs';
import * as semanticBrainRenderer from '../../pilotsuite/web/brain-scene-renderer.mjs';
import {projectBrainScene as priorV2BrainScene} from './fixtures/brain-scene-bridge-prior-v2.mjs';
import {registerSemanticBrainMeshTests} from './semantic-brain-mesh.test.mjs';
import {registerSemanticDesignClaimTests} from './semantic-design-claim.test.mjs';
import {registerSemanticBrainRendererTests} from './brain-scene-renderer.test.mjs';

// Exact current ordinary source/test/fixture bytes in the intended physical
// layout. These are provenance assertions of the separate synthetic runner,
// not a replacement for the existing project test or build/release process.
const pins = [
  [
    "../../pilotsuite/web/brain-semantic-mesh.mjs",
    82171,
    "539df4c97bdb1b45e5176614758914523d5a0b72da021e59931e6f521a9be2ff"
  ],
  [
    "../../pilotsuite/web/brain-scene-renderer.mjs",
    210310,
    "7e3857acb3e063f10a48916a2a88092f25fccb8f3c843856b78821f5a648587f"
  ],
  [
    "./semantic-brain-mesh.test.mjs",
    9643,
    "13b18fae89b1ea6009748a83587fb46135e30df374d579a1bf4e9c9ea16b1c46"
  ],
  [
    "./semantic-design-claim.test.mjs",
    6774,
    "030ecb7b77f28af4e512b1656a26766de96d0a048be76bbd3db8e9daa4e7f3c1"
  ],
  [
    "./brain-scene-renderer.test.mjs",
    31957,
    "7244ac2d92cf7241ad1132786394884c83455543c676761dc84a800df9525121"
  ],
  [
    "./fixtures/brain-scene-bridge-prior-v2.mjs",
    10428,
    "53c3c8ff0e5f9c51f01b0a9f08c520bd4f486922cc6db6cdce37c579b5490cb7"
  ],
  [
    "../../pilotsuite/web/passive-presentation-entry.mjs",
    18126,
    "6dac5b13c680447339445c6f884a6f025a9aed7ffc578135cc8e550843838510"
  ],
  [
    "../../pilotsuite/web/bootstrap.mjs",
    1089,
    "eb7ad8dc2fbdd8b76468df7a21eda23cb2d3a111d6b21d5c5f4d6999593ae493"
  ],
  [
    "../../pilotsuite/web/ha-index.html",
    5104,
    "4909289e1bdd269f5e8ba78a174335829bf8b3e1a9c27c2d43313ef587c41624"
  ],
  [
    "../../pilotsuite/web/pilotsuite.css",
    111256,
    "8c32ed7a39301e48fc2798fdd4b520356057ecc94f73e2f1b6d7eab2f158233b"
  ],
  [
    "./passive-presentation-entry.test.mjs",
    29220,
    "8b5541ef373f26932892956e68e16fb452bc0dc17b28f08607412424dc350583"
  ],
  [
    "./progressive-module-detail.test.mjs",
    11445,
    "8ddf6688c09538f4a24c0f904f0b1fa780961457079338a96a158195ca0b0bc2"
  ],
  [
    "./device-grouped-presentation.test.mjs",
    14871,
    "f08a63696333242ce1005cc876f055b3cb489957c254aed96e914170c2c81cc4"
  ],
  [
    "./house-overview-compact-design.test.mjs",
    13437,
    "6841c9006cc97fa66323455038dd807040dbba36e563cf4c9520264e17610a52"
  ],
  [
    "./independent-progressive-module-integration.test.mjs",
    9529,
    "74848269b7c4be2364dcf1110350e9eb3f9981a1ccb4eefe292c32c6569dcc8f"
  ],
  [
    "./independent-house-compact.test.mjs",
    18114,
    "3cb5ad050408e672dd8eafdd0e2a54a30e09bd752e68e5fb2b3a57944279f29c"
  ],
  [
    "./independent-device-grouped-presentation.test.mjs",
    16367,
    "aadbdbf61c89128c97d5ed7e0522d42f3c99d1e3b1b126b661cd2567cacb9a55"
  ],
  [
    "./fixtures/design-v12/module-detail-renderer.mjs",
    44746,
    "42109689990a3c8a6ccc421cfd936855a8c3494c3e8e35678dd7a13a4ee52375"
  ],
  [
    "./fixtures/design-v12/zone-device-inventory-visual.mjs",
    29615,
    "6eaa48e87af2144f6e0e9413ff4fe0f0568c6f645d7f58335a9bb886f3046c92"
  ],
  [
    "./fixtures/design-v12/house-overview-renderer.mjs",
    29589,
    "0e761b2484babe5cf015a04f45755219ad4cb59c2531857583ff61d06f60b609"
  ],
  [
    "./fixtures/module-progressive-historical-comparison.mjs",
    18052,
    "f5baf807f30f3486015467158c65c089d035b25a4009619866c591a2138ccb56"
  ],
  [
    "./fixtures/house-compact-historical-comparison.mjs",
    7560,
    "d611cd82e150370ccf92e97c6bc8733956d2107b038e386774731eb4e7a63c2f"
  ],
  [
    "./fixtures/device-grouped-legacy-appearance.mjs",
    10994,
    "4eb746ed79b14a93f0c48f9db6890f1b20d992092aa4ef587cfea87e5dcc87b9"
  ],
  [
    "./area-room-measurement-reference.test.mjs",
    23724,
    "6232e6532c630f64469c8fd537d7160d406aee44d8d0515d631b77656483197e"
  ],
  [
    "./fixtures/area-v11/app-read-view.mjs",
    24108,
    "3c16956deaaf1b41911203f9f65400850175d8b978a47daf1e8ea7c1d957c53f"
  ],
  [
    "./fixtures/area-v11/house-overview-renderer.mjs",
    27786,
    "5d4d8d0fbd65de94de486d1e0e5f034bdac12fc748c0d8536ad5fddfeae38fe9"
  ],
  [
    "./fixtures/area-v11/house-state-overview.mjs",
    17425,
    "a3dbb1172aeb469c1b188d2fa138d37c01922bc56cb20a3d8de776f0edd83bea"
  ],
  [
    "./fixtures/area-v11/measurement-history-projection.mjs",
    15504,
    "da9be2e81fe1e052db5f314dbd1a96e751c0eb2ef95dda1781baaaa168354f97"
  ],
  [
    "./fixtures/area-v11/module-detail-renderer.mjs",
    42488,
    "624d120d838a5dfbab8b4995c478626da2d1bb00237d4dd5236268c9a3173ec3"
  ],
  [
    "./fixtures/area-v11/native-zone-snapshot.mjs",
    7169,
    "ff3cfc4ed26c9e078eea7194778fd3164b72e96c8877434c321ed705d12ee89e"
  ],
  [
    "./fixtures/area-v11/selected-zone-device-content.mjs",
    11173,
    "2f515847a81b4af78e594c7155ab85df41500bcbdbc671b3c05bab94c4ae51a0"
  ],
  [
    "./fixtures/area-v11/stock-selected-zone-pane.mjs",
    23551,
    "30646fa530d369a8baded677010b6f688f76ee69e12407597fa6b4f26a491230"
  ],
  [
    "./fixtures/area-v11/styx-module-context.mjs",
    29402,
    "1292493e00ad0e70608d03d6b91153b35f2aa5cc85a5578179a23203f546f178"
  ],
  [
    "./fixtures/area-v11/zone-device-inventory-visual.mjs",
    29565,
    "d5feb0b296aa2ec72effa3ceeccf3a22f0131d4bbada81bff2cafab6add5f3c3"
  ],
  [
    "./fixtures/area-v11/zone-device-inventory.mjs",
    17154,
    "49090af265726b2f2bb2f3234b74a86e1bb2d1528426bf59719f18e11b4efa32"
  ],
  [
    "./fixtures/area-v11/zone-module-composition.mjs",
    21865,
    "f47866ba0ffa2ae8254ea18c00a1b0c3d97be54a2e0171271e2316c2cf574e56"
  ],
  [
    "./fixtures/area-v11/zone-native-inventory.mjs",
    13226,
    "90667a7e3bd91ac8e60dc21cc23d13b578fddd42e3f116212eb098ede13c8ce8"
  ],
  [
    "./fixtures/area-v11/zone-role-reference.mjs",
    13941,
    "584c6259a6bd8ed9179d610eaeb6fd294ed7a056ece2af27119b3b646578c069"
  ],
  [
    "./fixtures/area-v1/zone-role-reference.mjs",
    27184,
    "4e9347a8bfa2a6d6747dcf5bcb4f66f975f8117a26d9cd4ff451a4aed94b6482"
  ],
  [
    "./fixtures/area-v1/native-zone-snapshot.mjs",
    8125,
    "4c683fba54a72b1e9990c70ecad42ef9d03ea1dcb37c4cf3a19492606089e048"
  ],
  [
    "./area-room-identity-consistency.test.mjs",
    4468,
    "d187009b4f045112e5b426f18a25ec9fda1195d31fc9ef0f8269fc4f175a46de"
  ],
  [
    "./independent-area-reference-oracle.test.mjs",
    7436,
    "1e645e73673244d252f59e6015fb8f182952cfc55c64095942eaeb6c62da24f6"
  ],
  [
    "../../pilotsuite/web/house-state-overview.mjs",
    17708,
    "ede0cbd0c44850dd5cef33ce8dc0bd65730756f0f5cdb57474db0ad9e3af88f9"
  ],
  [
    "../../pilotsuite/web/measurement-history-projection.mjs",
    22059,
    "39e66fd68944764032e6bafdebd3b947c223d946c1408eef8383e93110d2cfdc"
  ],
  [
    "../../pilotsuite/web/module-detail-renderer.mjs",
    53269,
    "440ef9742ac562ecce78a69b775aca82ea1dca31975b37bef0dbe95d5ca0f2a0"
  ],
  [
    "../../pilotsuite/web/module_parameter_display.mjs",
    7268,
    "4d442f043b5f681a0c35d7d7729ec15689c5d0971f983a34ad1578789fdb5192"
  ],
  [
    "../../pilotsuite/web/native-zone-snapshot.mjs",
    8125,
    "4c683fba54a72b1e9990c70ecad42ef9d03ea1dcb37c4cf3a19492606089e048"
  ],
  [
    "../../pilotsuite/web/passive_rule_flow.mjs",
    12974,
    "2d68c268bc65f91385a63b3ca2223a5b3b8c9c885783fe781fd919b5e6d12ffe"
  ],
  [
    "../../pilotsuite/web/styx-module-context.mjs",
    29402,
    "1292493e00ad0e70608d03d6b91153b35f2aa5cc85a5578179a23203f546f178"
  ],
  [
    "../../pilotsuite/web/template_offer.mjs",
    6505,
    "c98b05acc41b5eee8d5f224e4ce1771619765b52ed8509941bf3ce54d5d4b9bb"
  ],
  [
    "../../pilotsuite/web/w08-learning-attachment.mjs",
    6685,
    "ce50b8d42f9614b33b4affb488a6dd5d6613461ae22be30f4820eae2f39a95cf"
  ],
  [
    "../../pilotsuite/web/zone-module-composition.mjs",
    22056,
    "f9646836a2c3346cae09e3312f2c89e1b9654b480f9de2dae252355e9fc2d106"
  ],
  [
    "../../pilotsuite/web/zone-role-reference.mjs",
    27562,
    "bb7fb46aea6c1b8f7c6904df9e4e32d2a26a261da51b2e6ea5e4cd13c608d9aa"
  ],
  [
    "../../pilotsuite/web/zone-module-pane-mount.mjs",
    3831,
    "2ae4b3dee0d6ca3321d22b6dd6252ce8b26eeab4af6a56a95f94a82f022c3e17"
  ],
  [
    "../../pilotsuite/web/app-read-view.mjs",
    24176,
    "97a0f5c7ba28defd2ca984bdef7bddd1523d80561416cde04a13161cd49ca77c"
  ],
  [
    "../../pilotsuite/web/zone-native-inventory.mjs",
    13394,
    "472b895b32c788744d274348fa96d1d56cd309099b63aab6e49e8aab4647d5a8"
  ],
  [
    "../../pilotsuite/web/module-parameter-draft.mjs",
    7504,
    "591286f37c45d25685e4c499f7db8febcc341dbfe9c416b4dff3b99ea45cfea1"
  ],
  [
    "../../pilotsuite/web/rule-flow-visual.mjs",
    13321,
    "e32a6dfd49e931858cd3977eab11173765432f77caa588fd783360a0db964d02"
  ],
  [
    "./module-detail-renderer.integration.test.mjs",
    48990,
    "e293a81f570817df0071e04ba2fa0602c2bf6abd9502a68dd6cd42a21fab6c68"
  ],
  [
    "./native-zone-snapshot.test.mjs",
    13605,
    "cc7786ffe9bf5a28f5ae8cc6636450a38410db0c1579b2e4b28ebcd495af6544"
  ],
  [
    "./styx-module-context.test.mjs",
    10792,
    "535fd5cb6b6e51884adb135c735b4f4599ccd1c61c2feec0a878874f68a7232d"
  ],
  [
    "./test-house-state-overview.mjs",
    19603,
    "a58f54fd3fe09fd4285924ce911ede1dff91ff5a84284dae9d3282edf400f95c"
  ],
  [
    "./test-measurement-history-projection.mjs",
    19350,
    "20c82d237f6906659d281202c2df4d7ccec1854d4c7dae9dc323a22d36d3745f"
  ],
  [
    "./test_module_parameter_display.mjs",
    11196,
    "d5a88debe209dce644955e2772fab889082887cdcc474919d3cc431807dc1703"
  ],
  [
    "./test_passive_rule_flow.mjs",
    18924,
    "8b277c7c85d3d99ce9e2587fe1f5350166daf3ae9256469c2115b6ae739d4d37"
  ],
  [
    "./test_template_offer.mjs",
    12911,
    "c82e5d708012a1562deccfc025026ec5c2b254b3a5e70b03e1cc66f9383324db"
  ],
  [
    "./w08-learning-attachment.test.mjs",
    6230,
    "61587775fdb18db8e9f30fd9ccbe676dd8bfdd77ce0c23b57e660a1de03a8d7f"
  ],
  [
    "./zone-module-composition.test.mjs",
    31922,
    "49ac0ee071f245cf6a33664ada87401d6d50a300faba5cffe8810d53e9f2e30b"
  ],
  [
    "./zone-role-reference.test.mjs",
    18429,
    "137991d1d18ee0a2d7ad090ae84d7f068ffb0ca291a08e38ca51a66b38493ab6"
  ],
  [
    "./graph-v3-composer-repin.test.mjs",
    6262,
    "8e481b19673efca1afb047f6b77dafc177b9fedf3c1d8d690d782c7c5559b528"
  ],
  [
    "./zone-module-pane-mount.test.mjs",
    17577,
    "2957fd390eee3dd16997a07bb99dc7b9a2f44a3acd3a1fffe82c237a55a9758d"
  ],
  [
    "./app-read-view.test.mjs",
    38646,
    "f79919fd711c475476164127e1e0b1de97b88dbce1e50b076de9bb02fdaef177"
  ],
  [
    "./test-zone-native-inventory.mjs",
    18363,
    "5f6311e115227ac65b7ce577727f27ae5f9b9343d9c9c7892e621473da5774ad"
  ],
  [
    "./module-parameter-draft.test.mjs",
    15538,
    "d01e927871933f73bea8ac6f3ebea4d0271639e3b52117b1c59b2ca35298f021"
  ],
  [
    "./rule-flow-visual.test.mjs",
    16088,
    "e2b1c68273149471261cfde4a666bb4544dbc69c54c619f16123a6c2f7b60c58"
  ],
  [
    "./fixtures/n3-declared-coverage-reference.js",
    3229,
    "7fee5e03a33286a3f8c94f24aff9da0087835694dd0b434a286e7b74581b16bc"
  ],
  [
    "./fixtures/native-common-interop-fixture.json",
    2081,
    "21abaf068d2547fde477daeb75f0383863b8f78483e3d1ec4cdbb6bcd190c059"
  ],
  [
    "./fixtures/native-distinct-alias-fixture.json",
    2028,
    "41312dce176d0b94ab371e1a47d19f3b8d1b894c429ffdc361670ae3a23d5e0d"
  ],
  [
    "./fixtures/native-distinct-alias-projection.json",
    2630,
    "221cc8a78cda4f990be4487d3cbf42a298df8e01f3a5be8e54fee6abac1f2343"
  ],
  [
    "./fixtures/w08-attachment-fixtures.json",
    21045,
    "f1cb5d4e0d64c4fd18bad8016e77e6c9772818f4565971f364371b68439858ab"
  ],
  [
    "./fixtures/w08_common_dto_fixture_bridge.mjs",
    1797,
    "5528a56376f2d18e6d13feba292467fcb4f782965d8b82d366e695b61b22f396"
  ],
  [
    "./w08_common_dto_fixture.json",
    2731,
    "5f20ec01887a4a31a376b74ef8caf100444cd779398dee928f39ec63c0cc5d25"
  ],
  [
    "./fixtures/app-read-view-v1.mjs",
    15311,
    "cbbcc111cf0d323e63158153a287a7098daca2d8ba0b9b73cea05e4e821b5fc4"
  ],
  [
    "./module-detail-rule-flow-composition.test.mjs",
    11685,
    "bda8a0c8c58107e42ceafd5db2e8400a92b01899d8b7c3fff78d6679b27ac357"
  ],
  [
    "./fixtures/rule-flow-visual-fixture.json",
    3484,
    "95afb04eab4add4a306ca002c001cc60b6c92a5fa07e15efc0ca7183dece3938"
  ],
  [
    "../../pilotsuite/web/zone-module-view-lifecycle.mjs",
    16769,
    "adfd02939d4ef9fab8ffcab4636aaf515c8fa84c8b96260f51ee501a040b2cb2"
  ],
  [
    "./zone-module-view-lifecycle.test.mjs",
    19470,
    "1eef91779c0664abefcfe243d9db686b6d696c05d1c2531a099b3132ea500fd0"
  ],
  [
    "../../pilotsuite/web/zone-device-inventory.mjs",
    17467,
    "606fd0ac838004c30cf74ca19494ea2b1d9e7706bebc7d1ea9090b091ab71de2"
  ],
  [
    "./zone-device-inventory.test.mjs",
    20534,
    "f6431b17e9410d43b095d861d35970abab7a6aae70d8521dd032c9ae3036784c"
  ],
  [
    "../../pilotsuite/web/brain-scene-bridge.mjs",
    12119,
    "b59f3944837b71d1ebe9df05f1f921871a1e2350fc605099bfc629febe4766ad"
  ],
  [
    "./brain-scene-bridge.test.mjs",
    16038,
    "b05e9393cdef911abc3a2588dbe999992ee218a41b82ae721a7850dde349ae9b"
  ],
  [
    "./independent-brain-scene-v2.test.mjs",
    6686,
    "706812984524a26d4e99bebc60adedf421173df47737ff766870ee6724e3fb9b"
  ],
  [
    "./fixtures/brain-scene-app-fixture.mjs",
    8773,
    "b28334fd1891ac5d5ed499ab92be7e94d68bb2b931156232a50786656faaa1d4"
  ],
  [
    "./fixtures/registry-shaped-caller-fixture.json",
    5630,
    "0432cd7883a98f45b860f009beeeb31cd1ae5b528d5096b232619ca9e22b57e3"
  ],
  [
    "./registry-shaped-caller-fixture.test.mjs",
    10991,
    "0de18c73fb9fda5b70640e4cdc9634f17749e6d52b2f0d8e4c1668098bbb6ab9"
  ],
  [
    "./independent-registry-caller.test.mjs",
    7584,
    "eb98880af2df8b9e4427a721784d84bb54be104504e8f9c398b11224691ee0a4"
  ],
  [
    "../../pilotsuite/web/house-overview-renderer.mjs",
    41942,
    "be7e29d08e00cd57aad0c9d7dd8eb9be61e23cc121b437202a576418cd49f7f7"
  ],
  [
    "./house-overview-renderer-rendererv4-shim.test.mjs",
    18524,
    "3c6fe631189f9423f411a4485cc9dab65631f4a7a6d5d66611deca17e76bfb50"
  ],
  [
    "./house-overview-presence-consistency.test.mjs",
    5254,
    "ef6c65197c871c868ba007aa08a2bda2c3982438866f9eb85046641f3095af11"
  ],
  [
    "./independent-house-overview.test.mjs",
    11211,
    "44f3c70aebf56ada018568bf2385774a9ab99c2c6001cde7c2f81cb3ade5c8d5"
  ],
  [
    "./independent-house-overview-v2-guard.test.mjs",
    3458,
    "e721ea60f010ba5c3a064a701c07146e2ce232b39ffaab421796b480b7aa6e2d"
  ],
  [
    "../../pilotsuite/web/selected-zone-layout-preview.mjs",
    4817,
    "a2e38ac4713a98c4ed4a2ca2f94d9bfeb1fb1ff59cbd0ed7e555ea27bc056a77"
  ],
  [
    "./selected-zone-layout-preview.test.mjs",
    6435,
    "395a60557ce2d4f024cbe17221f1a5d1c3255ed250752fb55c16b9172182219f"
  ],
  [
    "./independent-selected-zone-layout.test.mjs",
    9167,
    "24b5d1354d73da2ff75679ee26fa4d90d7d555233760d12c2cfb1ed27d6f893b"
  ],
  [
    "../../pilotsuite/web/selected-zone-pane-assembly.mjs",
    3901,
    "3478df2f32bf7beb2dfae2f1b6a9ae1638e04c3dda5ef49693a705ce655a7024"
  ],
  [
    "./selected-zone-pane-assembly.test.mjs",
    12730,
    "ed709c3a58eb33c0551b19e7afaa6098a49be0dcbe9e6a2d1bf08932cceb7126"
  ],
  [
    "./independent-pane-oracle.test.mjs",
    6737,
    "2b5452faa57ef61417b1db581f9f3659794a9f4854bb1cfa57861b877bd49c16"
  ],
  [
    "../../pilotsuite/web/stock-zone-host-input.mjs",
    13402,
    "e4f73884611b67fb88d0029202cf0231e7332783c5c77f3a47843a4d9da2789c"
  ],
  [
    "./stock-zone-host-input.test.mjs",
    17896,
    "67e239e6f1d4390a9280030bf6271cad5e4e96cae9471977b82ab0cca9fa8fb3"
  ],
  [
    "./independent-stock-zone-host-input.test.mjs",
    15010,
    "5264e86307e19d2a4c558dc7aaf82bb6beaf3e3fb2ba3b10e6e6f8bede7eed08"
  ],
  [
    "../../pilotsuite/web/zone-device-inventory-visual.mjs",
    52820,
    "8f8cd7ad179f16813db0331dd0098da0396d92b195fd0b50fd3aade235e9ac10"
  ],
  [
    "./zone-device-inventory-visual.test.mjs",
    14615,
    "e22b109d8600a22c4565720911c9aeaee0726865b048950481a0595bfefab0c1"
  ],
  [
    "./fixtures/device-inventory-fixture-factory.mjs",
    5080,
    "31ddde983d9a600ea6ad97a356fb9e8ef2c303f37afcb8e3be5781acfe0a87dd"
  ],
  [
    "./zone-device-inventory-visual-narrow-v2.test.mjs",
    3570,
    "66343314a74f83ab673b2d556bd24cd782bf7299d3b5507bb6306aed413d6dea"
  ],
  [
    "./independent-device-visual.test.mjs",
    11767,
    "547791a5b64e847c499c57a9183da72d63ec1ab51a1356ddba4384cc7c2477ad"
  ],
  [
    "./independent-device-visual-v2.test.mjs",
    11373,
    "0ba37a343dfa941f4555464145a93896304e341b54804a872f23f39b5bcd0708"
  ],
  [
    "./fixtures/zone-device-inventory-visual-v1.mjs",
    16197,
    "75ed970d9eb9d9cfb17f0246d199d8e87eff9b9fbc3eadf6e9235dbaf64682d9"
  ],
  [
    "./fixtures/w04-shared-caller-fixture.json",
    20348,
    "aa29b2443a0766bcf44cc0b85e52a9b2e1b74b2873699409ad19a35adb0cc41f"
  ],
  [
    "./w04-shared-caller-fixture.test.mjs",
    13736,
    "42e99ebc98b525688355f4c88717ac5ff3a6b7614354a0f73a41f4f3338c9c87"
  ],
  [
    "./independent-w04-oracle.mjs",
    9475,
    "6bab641a3183be94fd8ce1861614d063019d1e33d5f87278002fee1eb54475bb"
  ],
  [
    "../../pilotsuite/web/native-habitus-layout.js",
    1664,
    "820a68b44e2404b5d20d82361c4fc422d9391bf10373e13f04e6932a252208c0"
  ],
  [
    "../../pilotsuite/web/stock-scope-aliases.mjs",
    10172,
    "e3ae4e28775dd573181649577a5553e0b313ad41560f2545a06dc73f128a7719"
  ],
  [
    "./stock-scope-aliases.test.mjs",
    13959,
    "b0056f6b3c52319ccd29197c9ca45f9fbfe053d5b50e04439dde18ca82cad258"
  ],
  [
    "./independent-stock-scope-aliases.test.mjs",
    14253,
    "efedb7e86017449f7897bba1b567ce24042dea3f6beae97610f67813693759c4"
  ],
  [
    "../../pilotsuite/web/stock-report-value-correspondence.mjs",
    797,
    "cb0b78a2a697ee280a2bbb18e8a532b454cc1e7019df9be42a312fbcd2f6f03b"
  ],
  [
    "../../pilotsuite/web/selected-zone-device-content.mjs",
    11708,
    "605fc7cd2c9756b5c304f59d873500b13bb8a56315c5de3ebaa11f21449e9ca1"
  ],
  [
    "./selected-zone-device-content.test.mjs",
    14592,
    "a134c071e533330e57067e44eb67a2e0135b404c96b1ad29dc817529e6aa90d7"
  ],
  [
    "./stock-selected-zone-pane.test.mjs",
    14288,
    "7e7d11ac910ca967095a29e869df6db98b7a5fd2acedd2e1eace8c206cb33190"
  ],
  [
    "./stock-report-value-correspondence.test.mjs",
    7935,
    "e457c546155c7bc6bbcabb4789473e2d6e92fb8b766d03f0c7f394abbd63cfc4"
  ],
  [
    "./fixtures/stock-selected-zone-pane-v1.mjs",
    4880,
    "e7bc3a3694a5c863b18c9ec396b5bb50c9366acc79c789637a0139933f7cbcbb"
  ],
  [
    "../../pilotsuite/web/native-helper-metadata.mjs",
    11666,
    "05e2963e49174f57b835df7c9b977177279cc94d06aebea988fc7a72cf89ae6b"
  ],
  [
    "./native-helper-metadata.test.mjs",
    12120,
    "3be25707285dffdc15e1fad29ec9547c1169e142d97df809a08fcdf526084342"
  ],
  [
    "./independent-native-helper-metadata.test.mjs",
    17397,
    "78e6faacac43712871d45d39bdf13848bbd7a4ae64398122a4bce458b0b5c2f2"
  ],
  [
    "../../pilotsuite/web/native-helper-metadata-visual.mjs",
    10775,
    "71259e3eaabcb38a78a443c164d7963c8919aa325ded564e58de946a0b652b0d"
  ],
  [
    "./native-helper-metadata-visual.test.mjs",
    11798,
    "e51f916579d1d59b3010c9e7c9367844a6a4e51c11df563021af30dafb8539f7"
  ],
  [
    "../../pilotsuite/web/stock-selected-zone-pane.mjs",
    24798,
    "f99e1e7528ba55a3f9b0536575e8ada82e05fe93f9e75ce2da340bee929840d9"
  ],
  [
    "./optional-devices-vertical.test.mjs",
    12849,
    "21852696e4cbe9061ba08f23d77f7fc0224df3cedd41a3c24d8f170e654377ca"
  ],
  [
    "./independent-native-helper-visual.test.mjs",
    12388,
    "fed2588890d9de9edf3727133960516def11ff1313b29b978b855e8d092a0c14"
  ],
  [
    "./fixtures/stock-selected-zone-pane-v2.mjs",
    5813,
    "889a4c8a385cfb18ec4c15d79ac45fb11833a20d3052def39cd166be44028906"
  ],
  [
    "./independent-optional-devices-vertical-v3.test.mjs",
    15276,
    "ed0dc343b3933f61a18ff7d36bbaff612cd523602a55216a9c73f495ee7652ae"
  ],
  [
    "../../pilotsuite/web/native-helper-module-card.mjs",
    5998,
    "b42687c7a4e5b2fcc582e9a104d53e7706144e2be8675c32942574a3159de8f5"
  ],
  [
    "./presence-anchor-core.test.mjs",
    16492,
    "3af38e6bd96a93e7b4a1b5eb015072bd3ba852ae42c644f4b0b6ab002aed8a2f"
  ],
  [
    "./independent-presence-anchor-core.test.mjs",
    10229,
    "b04c6ad1c5f8edb42e62a7657122a11022429fe94965b15c6a9291ef0cf2b4f6"
  ],
  [
    "./canonical-anchor-resolver-v4.test.mjs",
    5031,
    "22d6cd7305a1bfbe70df0eddecca1360afb587a283906d12c3c73240ffe2d0e0"
  ],
  [
    "./anchor-consumers.test.mjs",
    8810,
    "1b35de084bae15ceeb0d0502690689fd60d42667c1ff8403d5f18891e251ba76"
  ],
  [
    "./anchor-app-integration.test.mjs",
    9766,
    "44948ede3ae549d553637bccf815ed338ed94a6f12e8b5d2dede6306ea33e7bc"
  ],
  [
    "./independent-anchor-app-integration.test.mjs",
    13238,
    "08729207189258fde6df8bd547cdd080824c786855a902f0776c7771e89e924d"
  ],
  [
    "./native-anchor-consumer.test.mjs",
    13290,
    "5abd1088193f07b58cbe25020bf00420a888e8fbb6c7a0aab3c1ac8e89801036"
  ],
  [
    "./independent-native-anchor-direct-consumers.test.mjs",
    10874,
    "2ecb4e7b4c4c842e372633f0ba9506a5499b9c5c79ba1ab0269d09782ab15fc2"
  ],
  [
    "./independent-house-anchor-overview.test.mjs",
    9188,
    "d36154754d55ba7188f7d9c957d47a3c241724ca82ce2122b355d7a06c824e95"
  ],
  [
    "./presence-anchor-readers-compatibility.test.mjs",
    7906,
    "4ab1259e53afa5abd0a6ecce8a1529fd2c6436449dfe9003379565f0ddbd053e"
  ],
  [
    "./independent-reader-compatibility.test.mjs",
    9211,
    "9c4fe89774f15a0d15a513fb064985ee11b78b3cceaeb45055deed09afc185b7"
  ],
  [
    "./native-helper-module-card.test.mjs",
    15780,
    "732b695fac36add258e3e0f1b62670a05a261900cad3ce8c65dc4f4b0b0a5cfa"
  ],
  [
    "./independent-native-helper-module-card.test.mjs",
    11135,
    "5667706c01ada3ce8d370bcd932a2d8b92851fdbd9c59ce6be7bd0311cbd1e04"
  ],
  [
    "./scope-alias-vertical.test.mjs",
    13370,
    "671c6d7b045ffa79ebb0a2010dc4b4b5a3f4f2c9d69e78e43c788a5431b39129"
  ],
  [
    "./independent-scope-alias-vertical-v4.test.mjs",
    16187,
    "7637de42544a8db2047d8b53f4246cfc0e0a7ff152df0540c169b7ddd25456cb"
  ],
  [
    "./native-helper-vertical.test.mjs",
    15155,
    "708cd3d633b42e9dda8da83c00d8d44a95f343352bc158f2778e3955aac05b7d"
  ],
  [
    "./independent-native-helper-vertical-v5.test.mjs",
    18305,
    "e731e966f19b820211b3e8d2be9d9e766bc625bd2d85e425fa6374bde36c4b39"
  ],
  [
    "./presence-anchor-vertical.test.mjs",
    17200,
    "9fb93f0284fccb9742563ebf1ee372088305ecbb2c774108f20a5aae64ca62ed"
  ],
  [
    "./independent-selected-anchor-v6.test.mjs",
    16378,
    "4630243215fa6b2c350ed4373bf5c5e1c51f651a510974ff56a6754cd7353dde"
  ],
  [
    "./fixtures/anchor-legacy-v2/zone-role-reference.mjs",
    10702,
    "7e052877878c99b23ce32ab83bbd7eca9d945246fe813b862a82860dff818315"
  ],
  [
    "./fixtures/anchor-legacy-v2/native-zone-snapshot.mjs",
    4793,
    "f367a8434f316098d2ecbff6c5b74ebbc9e0325d07b23c7cced4722ed58c3125"
  ],
  [
    "./fixtures/anchor-legacy-v2/zone-module-composition.mjs",
    17799,
    "8a1c1366eaefb58c0786650fd2ba20fa6f893d54d125f3cc94732addb1c9fbfd"
  ],
  [
    "./fixtures/anchor-legacy-v2/module-detail-renderer.mjs",
    32196,
    "5a9b95c6692420fef62655b10c408e439f44f20f8a9160664ea4d3303d18bd42"
  ],
  [
    "./fixtures/anchor-legacy-v2/zone-native-inventory.mjs",
    11626,
    "f6bdb1da412f6debf363ec7056696fcb328bd67a9017d59fe20b50a2aa109f15"
  ],
  [
    "./fixtures/anchor-legacy-v2/app-read-view.mjs",
    18903,
    "84a47a87ffb7ed5dba60c445ab6594f8ee9c5ece631479d9e1f3aba53c6343bb"
  ],
  [
    "./fixtures/anchor-legacy-v2/house-state-overview.mjs",
    12421,
    "22827bd706c20fdd70b1ef0bb685d56bafe8cbf5a87943565dc9f38babafd846"
  ],
  [
    "./fixtures/anchor-legacy-v2/measurement-history-projection.mjs",
    15045,
    "eb2667adc6b3f39ee76291909aaa658e30da5c207cb3435ce462487434c4e557"
  ],
  [
    "./fixtures/anchor-legacy-v2/styx-module-context.mjs",
    14775,
    "ccddd12c566c21b9fcd5c0120ace5c1a513c906bad9f2921a09df059107d8aa7"
  ],
  [
    "./fixtures/anchor-legacy-v2/zone-device-inventory.mjs",
    14355,
    "a62f69d167925a196e77bf6c788808f530a9387ff79ad0846f2f8fcfddb30a4a"
  ],
  [
    "./fixtures/anchor-legacy-v2/house-overview-renderer.mjs",
    21035,
    "a3053657fddb670cca86600eb3a46c67c61d9b5bc62fa0903efa0be89de2e10c"
  ],
  [
    "./fixtures/anchor-core-v3/zone-role-reference.mjs",
    13509,
    "0113504652bb1648bd067970e8eca21b501273153bb4b6b7016b17a87a6f615d"
  ],
  [
    "./fixtures/anchor-core-v3/native-zone-snapshot.mjs",
    7169,
    "ff3cfc4ed26c9e078eea7194778fd3164b72e96c8877434c321ed705d12ee89e"
  ],
  [
    "./fixtures/stock-selected-zone-pane-v3.mjs",
    7261,
    "5358b1524bc4c5fb6efc12a6795cdc926d8a028764bbd01e11af9c6dd6764888"
  ],
  [
    "./fixtures/stock-selected-zone-pane-v4.mjs",
    10972,
    "ad55f867947129b48fedda085055aef808314d1df3819097bf87e0f76b099e6c"
  ],
  [
    "./fixtures/stock-selected-zone-pane-v5.mjs",
    14390,
    "9ee90b35d2cbbcb937dd61286e48706da4503d95235438793dde4aba7f08d43d"
  ],
  [
    "./emit-w08-presence-anchor-fixtures.mjs",
    3998,
    "d5b9b102251a31af8243a890af6cdeb6f309e1e7c8db3a787d3e3b86e08171c5"
  ],
  [
    "./native-observation-handoff.test.mjs",
    20421,
    "260b42909b2fdae3308a24a43bd873ba65118be9d440a16bc2d0b390c9885e71"
  ],
  [
    "./fixtures/native-observation-v7/stock-zone-host-input.mjs",
    10211,
    "2cd217af8258a6b9951f4bacc3809bdaadb634c08a9f0d94011abe85ad9a7b54"
  ],
  [
    "./fixtures/native-observation-v7/stock-selected-zone-pane.mjs",
    16498,
    "fef9d5962d60071b7474df0527e02689984c12542b2af32c3b9c9b5db1362c99"
  ],
  [
    "./fixtures/native-observation-v7/selected-zone-device-content.mjs",
    10505,
    "c6140a91782da4f2d5325342dcd29fef677422cadd017af84d3381207bd13f14"
  ],
  [
    "./independent-observation-handoff.test.mjs",
    16108,
    "0c7713c24b3d51c190b81e2ef5564a427dcdbefd92e2900ba246e30e8f91339a"
  ],
  [
    "./house-profile-selection.test.mjs",
    11412,
    "5432d6beddf7a00c35bf1239dcac5f700904e0c1fa8e07d2587080c789a6a01b"
  ],
  [
    "./independent-house-profile.test.mjs",
    8442,
    "b8260c283a7fa356fa6c55bd61ae8518d37b495eee3cc7e61991f4860b173fab"
  ],
  [
    "./styx-document-reference.test.mjs",
    12844,
    "1996dfdda9af0ec2bbda31b141a14983cfe1b4f74c0a6a4b086c6aa49c3701b8"
  ],
  [
    "./independent-styx-document-provenance.test.mjs",
    9412,
    "4772642f665ebfb9d435a3bcd4ec354b67c25cdf528fc69d810bcd8f59e2edf3"
  ],
  [
    "./camera-preview-metadata.test.mjs",
    10889,
    "1e40882369ad04dd541624f789b0256dafb8bbae850711620fa5d83ec11ba30d"
  ],
  [
    "./independent-camera-review.test.mjs",
    14389,
    "fc2d5ecbb97fb754684e9f20bb80d410567a02656221f138496dfbb86ea29766"
  ],
  [
    "./native-script-inventory.test.mjs",
    13243,
    "50e5f997fe371ee59f4903e2111c2f0223a294f2f0e0a75162150ca492d94eb6"
  ],
  [
    "./script-report-coherence.test.mjs",
    3826,
    "acbf1ac229cd49f1f4592595a47a5bc4a4623ad7ffdeb31b664bf080685461f2"
  ],
  [
    "./selected-stock-pane-lifecycle.test.mjs",
    21425,
    "c78cb92b081a7886eed80c588202304bd032a2f92291a97fd2e985520b88fe2e"
  ],
  [
    "./script-scope-coherence.test.mjs",
    3397,
    "d259173299ffdfe6ea805929683c478f093b8ab55053843df4ded215908cbc3e"
  ],
  [
    "./independent-script-v2.test.mjs",
    7806,
    "2582158d7051ff74c4297a09186e77b05d686904a9493c54c45e2ad63900f212"
  ],
  [
    "./independent-selected-stock-pane-lifecycle.test.mjs",
    24887,
    "9292e95ceb014a0a8084187d1da0a7b69ac2d535149515316f5c0e1cbf5e672b"
  ],
  [
    "./combined-app-options.test.mjs",
    16545,
    "95b7c2a6692a89a9575c58153242e03e26435e7842aba9cbe4fac3c0c624e7da"
  ],
  [
    "./combined-app-house-context.independent.test.mjs",
    21991,
    "ef30f6b9060be2d81ee03ff81e7c4b0ab4a8666b74e5658b800817a2d3079b37"
  ],
  [
    "./selected-pane-app-requests.test.mjs",
    23053,
    "83490b77e2fcddb51ec8be8f2a54732d76eb3f7f70ee93e4c47eab8279ba19c0"
  ],
  [
    "./combined-selected-pane-integration.test.mjs",
    24230,
    "e412c7d3fe62fcaac843d40554839d5c187e88fc0e18f5dfb394fafaf4c5bbef"
  ],
  [
    "./independent-apprequests.test.mjs",
    15294,
    "35cb0d2a28d535e1aaea214c22a2181987cec89bf1ec2f603ed9b1fc6364b110"
  ],
  [
    "./independent-selected-stock-apprequests.test.mjs",
    37623,
    "465d0422badf36661d184f2030811cdf4260da85fd34ea02a23e8f613e1f60ce"
  ],
  [
    "./fixtures/f1-v8/house-state-overview.mjs",
    13114,
    "1fa84ab76baf80946a17b1b3036763ed84760dab241895029a6cbb7456f69c76"
  ],
  [
    "./fixtures/f1-v8/house-overview-renderer.mjs",
    23044,
    "4c4564502cd54e0baf4a9e6189c15d5474defab6f2af31733a2d9ace7312f4e4"
  ],
  [
    "./fixtures/f1-v8/zone-device-inventory.mjs",
    14803,
    "13f2ac757f61d003c74a1d866ad8d12f35bc9bbdf56398c22e652387bb0eae91"
  ],
  [
    "./fixtures/f1-v8/zone-device-inventory-visual.mjs",
    16748,
    "4a65e0009992d7873c9c1ac01e2a3da65e280336a42b95925a970d4a84a1da4c"
  ],
  [
    "./fixtures/f1-v8/zone-native-inventory.mjs",
    12071,
    "5ac2004ada41bfc8d99bba230aad482dc51d54bd24d71a45100d06d1068564b5"
  ],
  [
    "./fixtures/f1-v8/styx-module-context.mjs",
    15355,
    "5a878ced5cf7d5948209d707ac283af2802bbfe1eb1390e21c5f0ce25fbce9a2"
  ],
  [
    "./fixtures/f1-v8/app-read-view.mjs",
    19265,
    "0ff33ab29a4263ad4d071f16d29f3c9200852155c52ebd859d81689f1cc9504a"
  ],
  [
    "./fixtures/f1-v8/selected-zone-device-content.mjs",
    10664,
    "23c1cd798925926660705220c6f3a578faccf1cd55f50e55bec2a0a624037307"
  ],
  [
    "./fixtures/f1-script-v1/house-overview-renderer.mjs",
    23994,
    "994b2bcb1fc618d2ba8a1de9b8669c6f9a26bd7166ad03fd41ff5be1f6571bbf"
  ],
  [
    "./fixtures/f1-script-v2/house-overview-renderer.mjs",
    24610,
    "2cc09f594a53fad0553d6cd59f09d5091db479bc66ef19ded0c48fb14d5d933f"
  ],
  [
    "./fixtures/f1-script-v3/house-overview-renderer.mjs",
    25012,
    "6aa8ff7eb268e1052329249b71bca26e098d6a9b1b55f6e1272beff199a2eda8"
  ],
  [
    "./fixtures/f1-script-v3/app-read-view.mjs",
    19328,
    "c2b1ae4bd454806b2cf9531b2beaa43ed56c86de18982c6b9172bebd18d7537d"
  ],
  [
    "./fixtures/f1-stock-v7/stock-selected-zone-pane.mjs",
    16918,
    "b86adb50192d2da9a3b163198f8708336a477461608fe3cb00e4c3243a4645de"
  ],
  [
    "./device-mini-history.test.mjs",
    19478,
    "fb27e4a541ba2e5dea3d8ac6edea6a5067123d777d4400b9bbdf9767fdd3183d"
  ],
  [
    "./selected-device-history-binding.test.mjs",
    28479,
    "ef215f8e27983c96b8e1326010df6b63b4a57f34e0f03020716f6ce98303abc3"
  ],
  [
    "./independent-device-mini-history.test.mjs",
    13862,
    "569a17e70fe1f30bfa928b54f6080e07ffa2263fc96fbb95df5e043b2c5c320b"
  ],
  [
    "./independent-mini-history.test.mjs",
    47383,
    "cf320bb49959782a78ea09ad39fc67bb0395781e10fd90076d9b13d21bcecc63"
  ],
  [
    "./fixtures/mini-history-v9/stock-selected-zone-pane.mjs",
    18455,
    "4d1b3d048b56d5be53876afa09ea890a5597d26d0e2cbadf5391c918928502b2"
  ],
  [
    "./fixtures/mini-history-v9/selected-zone-device-content.mjs",
    10689,
    "f3fc78781b7871d23cb7c328bad8bc4cab7ed75dc96afa9ac53f26ac3cb51ba5"
  ],
  [
    "./fixtures/mini-history-v9/zone-device-inventory-visual.mjs",
    17841,
    "8d1d6a1edce4d8bf8ed81298744abc0d8c673c6d2c8ccea1e848f37c9b1033db"
  ],
  [
    "../../pilotsuite/web/module-template-offer-card.mjs",
    8966,
    "e6949d6b88bc71e35aca748ee98745c46f4f17b5a8c8d62517f901dd21c5bf93"
  ],
  [
    "./module-template-offer-card.test.mjs",
    22433,
    "9a0ee720db440226c325c3aa2276462b9de52e8cb7f4a15a13c69647136005e5"
  ],
  [
    "./independent-n3-template-card.test.mjs",
    37306,
    "68c615a52527674ca4437eeb7bcbdf2c718d6a7b9ea55d586daf3bd78ffb4ab5"
  ],
  [
    "./module-parameter-draft-preview.test.mjs",
    24792,
    "8ed1d29186ca9968b576b84cf2590e62caf516fe15b11ad7ed3327c9b2398dfe"
  ],
  [
    "./independent-n4-draft-view.test.mjs",
    19752,
    "5c0cf3abae58be1b0361bad6b9540bc670e390cadb8f47f5b0abfc215231f592"
  ],
  [
    "./styx-existing-app-evidence.test.mjs",
    23205,
    "3e625307ee51f23898e4ffe99c28a5b3bdf03ed0a7803f794dc23fe94e7883a7"
  ],
  [
    "./independent-styx-cross-context.test.mjs",
    19427,
    "93c988e1add6fd400044230a3dab733b162eb841ccc8836ab3477febf1c97cba"
  ],
  [
    "./independent-combined-cross.test.mjs",
    26944,
    "cf0f0f19e8083cf6f042afc281f33237e07d36cafa7a0b875292cc2a927f52df"
  ],
  [
    "./fixtures/template-offer-v10/stock-selected-zone-pane.mjs",
    23480,
    "7b010db5688eedfb6c46f24dc4688d727a18e8429669ff508afaa98886e91634"
  ],
  [
    "./fixtures/f1-v10/stock-selected-zone-pane.mjs",
    23430,
    "9daca9fc521cec7913cd8509d63d863c3e6f967be50b0f9191a900c2cd9459c0"
  ],
  [
    "./fixtures/f1-v10/zone-module-composition.mjs",
    18596,
    "895fcd82af2c7fe99e3bd2ff6e5727bb398f01aa36bcfacf109b5de53461aca8"
  ],
  [
    "./fixtures/f1-v10/module-detail-renderer.mjs",
    33739,
    "c40debc32f120d3f31e1cbb65e382aaafbcb94e65ce7b6d024fa2ab0418441f9"
  ],
  [
    "./fixtures/f1-v10/app-read-view.mjs",
    19888,
    "80e28acff5d1ea68de61868a0949a61d3c88778ac270398635777922b58a6ac7"
  ],
  [
    "./fixtures/f1-v10/styx-module-context.mjs",
    18862,
    "9247f8c11ee1fb183fd9bf06b571a646a1da22cd3e3fc2d80d9014805f1127eb"
  ],
  [
    "./fixtures/f1-v10/stock-selected-zone-pane-with-n3.mjs",
    23601,
    "8f67aea324f9e20fa68ca2c619281c36175d730a5823634469a641aaf7191473"
  ],
  [
    "./shared-zone-device-membership-badge.test.mjs",
    14975,
    "a0b60927ba8da1367439d13e04aa1076c371932d1ced8b84b51e6a3bb5cb802e"
  ],
  [
    "./parameter-disclosure-identity.test.mjs",
    17550,
    "416241582f438544da44401eb56bb1a8a0a6d072b3ea9dd8f589a346738d9d2c"
  ],
  [
    "./fixtures/design-v13/stock-selected-zone-pane.mjs",
    23626,
    "f63f84cfacf8eae2427b3278a63ebdb25a68ee3949c5cdd99a57440432f41173"
  ],
  [
    "./fixtures/design-v13/selected-zone-device-content.mjs",
    11198,
    "7f462e6eb1189d6101cdc0806e583c88882474b5f9e8cdedbee9afdc2df0ffc2"
  ],
  [
    "./fixtures/design-v13/zone-device-inventory-visual.mjs",
    33095,
    "c044d18772254ab913c90c8bbe7150365fd958d06a320bb2faf92b85978ca6fc"
  ],
  [
    "./fixtures/design-v13/module-detail-renderer.mjs",
    47758,
    "b25fdf2e530ea12e3e3e7bad9a29a49c91a7eefa5ff676778e70bcb5341475f2"
  ],
  [
    "./fixtures/design-v13/native-helper-metadata-visual.mjs",
    10012,
    "5b8fd62ca3bb30b610b71f7b9c7438739e41a6cac20d91cd7fbba3a00fc87b37"
  ],
  [
    "./fixtures/shared-badge-paired-n3-expectation.mjs",
    3027,
    "9633fba21f357011d8b1acbd66c813f5d36129776cc798e3a83665fc59b33dde"
  ],
  [
    "../../pilotsuite/web/ha-zone-data.mjs",
    184402,
    "17bf1bd6ff0f1c193db0e852c74d3b4d5de1c1c2ec9a77bc310d07e38b6170bb"
  ],
  [
    "../../pilotsuite/web/ha-presentation.mjs",
    146762,
    "112fa8485c33ab040868037f9540eb7025368dcf0fdebcc72dca09d4e1d63029"
  ],
  [
    "../../pilotsuite/web/connected.html",
    409,
    "7a44bc373512c0dc16965777d636a99e78ce21bf1f0352226627711475cf2bdb"
  ],
  [
    "../../pilotsuite/web/connection-failed.html",
    403,
    "11743c4083d713e5819eef67bc10bbcf50a72ff191f17080b807f2803347701a"
  ],
  [
    "./check_ha_bundle.py",
    18955,
    "f22b19cb2e72e90e02ac19fadd3d779d3699cea2f30a1d7198c20587ac181452"
  ],
  [
    "../../DOCS.md",
    124751,
    "bcb3daddcbeb5d5547c32349fbc75a05c1cb8cb212b673ae7ca28296cf433416"
  ],
  [
    "./ha-zone-data.test.mjs",
    47212,
    "3b3481a45734323763872c0aa2e06d3812b32345b1e7c97093c5855ef1bdaa65"
  ],
  [
    "./test_ha_user_data.py",
    12764,
    "101efc551e965f67aa40b70cbc8d905157edf704a5f87a08b2e2e7c2ea4c388a"
  ],
  [
    "../../ha_user_data.py",
    55193,
    "c38678e86df9e4571c25f87db0d8a02ce3972620c7e591ba90f26bcab1e5daa6"
  ],
  [
    "../../requirements-app.lock",
    175,
    "531c6944d971e0a60dbd5a7c5bba2f83971cbc666a5b586b980eee8aa8a933f3"
  ],
  [
    "../../pilotsuite_runtime.py",
    16722,
    "02cd9944c858f807a8c63561893966bddfa7ac5f350a9f59c0e877be5e71860b"
  ],
  [
    "../../Dockerfile",
    8967,
    "2720ab7ad40c0e1d1c09209b41f007cc2c9988c6b80d7925ea97082436069d1f"
  ],
  [
    "../../config.yaml",
    2462,
    "73e2f061ac4ac616fb903717daa01ddf21bcba3166833d9694a2cb32c3ae856f"
  ],
  [
    "../../../CHANGELOG.md",
    208285,
    "8b2d9220ccbbbdd7fc4063e9b05a564bbd4fe62c24bc43f0fd50984f8155b16c"
  ],
  [
    "../../../CURRENT_STATE.md",
    113440,
    "ff850db8a698970d492ce807a16caa77bccdb62d133b6b6550598f37ba391076"
  ],
  [
    "../../../DECISIONS.md",
    43148,
    "30c8202f424a55c19f8078a7b126716b0ecd6fac4b528d00319fd8d16fbd106b"
  ],
  [
    "../../../README.md",
    4258,
    "8597ad03017fdf80cdf03db71203648910b393b9c212af26f3376490b68aa793"
  ],
  [
    "../../../VERSION",
    16,
    "35a804b3ffb6995eca1801aa3932eaec400b1ba29613e7c37d7643900dd3a07f"
  ],
  [
    "../../.dockerignore",
    3890,
    "90fdbd5ea3ad81439c073d22edc67ec3be455a05a3b60e67a52e427a799b6dcb"
  ],
  [
    "../../CHANGELOG.md",
    207582,
    "1d8f3c83ed6008cb47caa6219d73c03cc2f32f2789c56e6c883e344b496f9016"
  ],
  [
    "../../README.md",
    1998,
    "c0ead50581804934f182ccb59f7c33025c0a179bb0740003ebbf36a9efc071a5"
  ],
  [
    "../../brain_layout.py",
    8859,
    "9683e0fcf8c92264ab5abf268c98d2463db9ee5343fc533d31bfd20360a82dd3"
  ],
  [
    "../../member_view.py",
    11879,
    "a8bca1dc4cea9d4c3bf1a476197ec653c1c17b273673435a83fa5c620380858d"
  ],
  [
    "../../pilotsuite/__init__.py",
    113,
    "62423e6108922d8aa8f86114e76a3b37d145730ce5fb8c4425651cafc9e58de9"
  ],
  [
    "../../pilotsuite/core/w08_learning_context.py",
    16414,
    "3bd2858de896fb8256c2296e1278e1f174241109d30ac5779978d261081b3eb2"
  ],
  [
    "../../pilotsuite/core/w08_wilson_interval.py",
    2816,
    "a91e68006c0f6a250b416bfc9e3af015f3ee05c23aa908ef531c0555e16f83be"
  ],
  [
    "../../pilotsuite/core/w08_window_display_reference.py",
    6896,
    "f116a3389db8a2a1d37dd3fed36b06aa8e1becdc19ab8cffb7e35a1dcb241032"
  ],
  [
    "../../pilotsuite/core/w08_window_reference.py",
    4910,
    "46f6b140d33d5ae6d6caeb945ef3da04e7a5be000ec4377302ce1cd5539d05bb"
  ],
  [
    "../../pilotsuite/core/w08_window_wilson_composition.py",
    3708,
    "fe158e282cbf4798d0b3958344be88eec57dc2aee93b18a905ef2b09729515ff"
  ],
  [
    "../../pilotsuite/web/ha-member.mjs",
    28808,
    "5eb34182f20426270f34df15a30f649742d0d034a456aa8ee04dc6b7a0503fe7"
  ],
  [
    "../../pilotsuite/web/project-wiki.html",
    55682,
    "a4195f55cb5753a74627be81f639afea0f7402fa7dd3526c73352d5d52d0f149"
  ],
  [
    "../../pilotsuite/web/selection-expired.html",
    452,
    "e25daf7a480140e0bbd451872da51be1b979c47a0fc388e93636d8e47c879999"
  ],
  [
    "../../pilotsuite/workspace_api.py",
    9206,
    "0a3d007ee3b65776ed0235c6b153cf41d5777b34ef600277069f41aac50caba4"
  ],
  [
    "../../requirements.txt",
    33,
    "77c7284b8dbf82ab8cd0c633774d16ef4d7411eb72f31f2d3d3ad43eab69a5f1"
  ],
  [
    "../alpha146_domain.test.cjs",
    379,
    "7c31fed67bf7d1ab1175bd1eadb33499e307426922dd75cb21fd2804ab2f5823"
  ],
  [
    "./__init__.py",
    77,
    "0c847e42c8532755acad11bba0d0eac186cadf09f1e200025b476e6487621022"
  ],
  [
    "./build_w08_attachment_fixtures.py",
    4195,
    "89cd8b8cd0509687aec310da6b8c92b02cacb44e4544e791ae0523b359c6cfb9"
  ],
  [
    "./fixtures/owner-806/brain-scene-renderer.mjs",
    31040,
    "0850c22a34ccb3d690a203cd9315d45792cf30712ccd433eb18e04aee0ab512a"
  ],
  [
    "./fixtures/owner-806/brain-semantic-mesh.mjs",
    68,
    "459b23513b571faca69f961e87482a4b6e09cf6e949c2f99a7d9d1a91cf0de9b"
  ],
  [
    "./fixtures/owner-806/house-overview-renderer.mjs",
    32399,
    "9a5c4273c20255b325737704dc853f33652d753e5930a13ac6554ea1095ad4cc"
  ],
  [
    "./fixtures/owner-806/module-detail-renderer.mjs",
    71,
    "7585a0fdd38f987cc5727946b70a7bd03563826f39d6915023098d4db0d2ae29"
  ],
  [
    "./fixtures/owner-806/zone-native-inventory.mjs",
    70,
    "e8c760f2f1191204543c609e3dcf5a9b981ecfb79f1f1f0a3c22023962f45ff9"
  ],
  [
    "./fixtures/owner-806/zone-role-reference.mjs",
    68,
    "1da6e68d86de32d2b58f2eb90b4d221c7bef057a59be6a4464b57cb54d844b97"
  ],
  [
    "./ordinary-zone-display-labels.test.mjs",
    8893,
    "73c86e3cc320b6edf52ba37ad62dd316e5e45c45d1dc6a92522ccf0c647cae7b"
  ],
  [
    "./release-layout.test.mjs",
    3118,
    "cb6d0212dbd54ecc26e74fad43480daeff00888849b4b05cea18d75b59d8db82"
  ],
  [
    "./test_details.py",
    8705,
    "323c33c45086cab781b4f379f92ca000d207df73b1f90a7063d36331136197a4"
  ],
  [
    "./test_layout.py",
    15896,
    "8ca417de71f4340130d3885c4702e7b2940643fd768c16c8441b4cd491494051"
  ],
  [
    "./test_w08_common_dto_interop.py",
    4035,
    "945195fe4bec65f83fb1ccb88ef55b461bd108b05ff9b2d7ef331ffe428870b5"
  ],
  [
    "./test_w08_learning_context.py",
    16840,
    "2faafe7e0605ee0ae55bf6b5880b6b49dfecaa0f723ab9a9d7c4b36e3e08dd93"
  ],
  [
    "./test_w08_presence_anchor_reader_compatibility.py",
    6012,
    "13cdf4def5a7e9d9e0024bda08beda687c7442de363a4f0f260bc843fc18a9cc"
  ],
  [
    "./w08_common_dto_fixture.py",
    225,
    "84af18875bbad0887f41707fcf00e728ff17b122e1712a4d3123c876940ac1f4"
  ],
  [
    "../../translations/de.yaml",
    2198,
    "f6ff669ad30aa7b6fe1433a7609274c182a0b3e1cb84aa35059214cfbbd96df1"
  ],
  [
    "../../translations/en.yaml",
    2058,
    "83c1b0f03c982ebc1ad802e3a28958b2237fa85c1222ff569be3339f9ceb85f5"
  ],
  [
    "../../../repository.yaml",
    93,
    "231510b20f0b413d36c45178ce5436c6ac13f5be75d319b818a10df875599236"
  ],
  [
    "../../model-bundle/fetch.py",
    2461,
    "5f4e8004ff95f7457dbc47e0ed2d424b6ba566373c4fd0bc8b0a3db4be4c99ca"
  ],
  [
    "../../model-bundle/manifests/qwen3/4b-instruct-2507-q4_K_M",
    859,
    "0edcdef34593eac1aa2be9c7d06c432dcf81945adca5eca2f27662c18f168ba0"
  ],
  [
    "../../requirements-amd64.lock",
    2588,
    "12122de8268bc08b301f3ba5ab4fb3a58693a1802e29bd907c3e709cac001143"
  ],
  [
    "../../pilotsuite/bundled_ollama.py",
    3200,
    "3a09ae8c90676fe103136f58a1a71479df671b9fe53f5548b43e96a4887fc402"
  ],
  [
    "../../pilotsuite/stable_presentation_publisher.py",
    13008,
    "3445b3b22f78ffdc016a11bce6f4eb5f4df827bc772e17db2826ffd3db63f8ea"
  ],
  [
    "../../pilotsuite/core/__init__.py",
    42,
    "640390b0ad22706ec015d37cf7e78a03477274cd3ca02f609daa8ebe1f8e8d64"
  ],
  [
    "../../pilotsuite/core/evidence_bundle.py",
    7479,
    "9b3798435da1030ebabf5f64c2050156c34cdcda131cc77505937e9a0a66e688"
  ],
  [
    "../../pilotsuite/core/evidence_store.py",
    8065,
    "6d96a3606712ff3d7d8bf1bb09d12920983e569c5dcecbb838d39b2a341af00d"
  ],
  [
    "../../pilotsuite/core/knowledge_query.py",
    16091,
    "64ac6e18ce271760855daf2648c7dc17d9a009dc47b9702f531d388e000b8a42"
  ],
  [
    "../../pilotsuite/core/settings.py",
    9740,
    "95821beecbe3b4d6b5de1bc83bcb39a6c10071d6d98c7c61ae7d24f49db5191d"
  ],
  [
    "../../pilotsuite/core/hermes_models_contract.py",
    7933,
    "2d2632853c0606a8add2ea191eead91f697586b85e0063b6bd1f94cd2721e303"
  ],
  [
    "../../pilotsuite/web/native-presentation-layout.json",
    127,
    "22666c8a9bdfecc200b87c721f63ed0639a85fe7715259baed6100f0b8027228"
  ],
  [
    "../../model-bundle/README.md",
    2064,
    "ba421c3ea4e6c4a1ffc6bd9f87f4d33c3459556368b425ae004d1371962b5bdf"
  ],
  [
    "../../../scripts/check_styx_app_start.sh",
    3351,
    "47cfe422491be77060c2af4c5564a82db6fa3acc5a6f75ecfc6e96059ee54013"
  ],
  [
    "../../styx_chat.py",
    9292,
    "eddc4f1bdbd1ba45431865eeff440e3904ca248aaa0772a2b6f7614997deedfe"
  ],
  [
    "../../pilotsuite/web/ingress-openapi.json",
    285087,
    "75ac55dddf14acffca93a3933f7652c983176fb717d29b438c01233d1bd8a668"
  ],
  [
    "../test_alpha169_styx.py",
    4521,
    "776807f4c79ae5725dbb63bb0376e92afeaefbacb6696cb2bc4f5351c871001a"
  ],
  [
    "../test_alpha169_ingress_openapi.py",
    24061,
    "f6ed0006c159aeb2b088251d7aa772a9fa444221551f2610feb343d9c624c289"
  ],
  [
    "../alpha169_styx_route.test.cjs",
    8630,
    "b2fc2fe99d5a4892208021840492bee4ee6a5556160b708e28559f5cd008f57c"
  ],
  [
    "../../ha_gateway.py",
    450333,
    "d8b5cd475e2c885640557146a4606364353db27feb071358ca96094daa1a0078"
  ],
  [
    "../alpha200_source_comparison.test.cjs",
    2853,
    "5c88705852a8eb0e0f28836b7e67fd71659c3a6aeed719bb97f493fda1902e05"
  ],
  [
    "../test_alpha200_source_comparison.py",
    4952,
    "ffe2637badf372b83f58a94e09ad4e3266686a483e5aafd0101dd869713825dd"
  ],
  [
    "../test_alpha200_light_kinds.py",
    2768,
    "1dcdbc2b7e683ee3939f077d2d42f215936b4a142574319bf30dbf8e5681fc3c"
  ],
  [
    "../../ha_reference_roles.py",
    37171,
    "c2c1eaf9a91b7473c1c97cbf69b40a511d9d8cb2dfa4644ad2f584b1a83f3e35"
  ],
  [
    "../test_alpha200_reference_roles.py",
    21947,
    "fec5c87639c2004b747e834f739e925ba21ea9987d6bf921a64c87ab55d29ef3"
  ],
  [
    "../../ha_time_policy.py",
    35585,
    "af378067b402a2e41addfcced21cf83e69361d5d1835ec55f76b312c2964dbb4"
  ],
  [
    "../test_alpha200_native_solar_time.py",
    4308,
    "6f50238457184ccfea868cd39715e3f196ca232f34fdcb33464e06f9f77c8249"
  ],
  [
    "../test_alpha200_direct_time_shift.py",
    7700,
    "2d7e730bfed467c0bb06cca8fe3b113db05de5c3fee05eacd626fc12197f59c7"
  ],
  [
    "../test_alpha200_time_policy.py",
    22278,
    "3f3d9b19afd343133f9b58ccc4b6c6f1c23cd68b16e370fdbd1d8d05282dcbca"
  ],
  [
    "../test_alpha200_rule_census.py",
    8674,
    "308b5048732bbbc9f5f6bbf207702e809de592f88f545860befd7c19c74d458e"
  ],
  [
    "../../ha_rules.py",
    117371,
    "4054bef037c11f38a29374d69586e21f24a1ecaf12cce72852f588c8ef274298"
  ],
  [
    "../../pilotsuite/web/ha-actions.mjs",
    40001,
    "015745b4bb6e0e9207afa856e44f63cc434f3c636c4e650fece60c3ba2e49486"
  ],
  [
    "../../pilotsuite/web/ha-rules.mjs",
    95537,
    "9c7f3ebc1c156c409e3eecb44201ac5570596874072334b76347374efd59e371"
  ],
  [
    "./test_app_access.py",
    76193,
    "c819fd095502d7c994f09ce77254796fbeb8aa51265582fc58a55cae82f536f6"
  ],
  [
    "./ha-actions.test.mjs",
    34220,
    "c37d9f82ad7f5ce896d37e98e5f974b674148406c23496ef722ead6726318db9"
  ],
  [
    "../../../scripts/direct_app_journey.cjs",
    20361,
    "c6b57c8720a9bfd790c51692096b00917a797bbc63c3a3a73a8b06f7f4c93fdb"
  ],
  [
    "../../../scripts/direct_installed_core.py",
    2860,
    "3173afc79f2963dad55af7988fdd6aa0e33cbab09a3c4b07aeeed884b83e99e7"
  ],
  [
    "../../pilotsuite/web/brain-atlas.mjs",
    34665,
    "5dd6dcbb7207084b7ce9cc4f89317b0b072d21c020fcea41067b1939687ecdc8"
  ],
  [
    "../../pilotsuite/web/brain-orbit.mjs",
    6942,
    "82dc72e7bba2c066131c7e8a71a6b46f9d238002f2a28b0c9be09b073f5c7331"
  ],
  [
    "../../pilotsuite/web/start.js",
    880,
    "d168ad9cd6e5e79bf6bd269e176ba376cdce29eb7c97902a2aaea4ad5811e870"
  ],
  [
    "../alpha149_cards.test.cjs",
    23687,
    "5fd78cd0592b2350f3bf9bb675fad57b475552e388bb9796af4e8a01dd039747"
  ],
  [
    "../alpha149_house.test.cjs",
    16809,
    "d1480b105fe0c60dc6c4247f6cdc881ac9315702f9b99b5d7fc435b770965b98"
  ],
  [
    "../alpha149_live.test.cjs",
    40041,
    "967353220e12784467f96b12c9c48d2b8f78dc5eaf9eda9ede5985ef78d4d457"
  ],
  [
    "../alpha149_rules.test.cjs",
    23570,
    "f6e0cfca6ead81384be28b38a60cf6db8d78953025e7bbdf100d18c5ce466e5a"
  ],
  [
    "../test_alpha149_cards.py",
    4948,
    "ab4e768a6497a73bce2270844e9a336cd7a17efd632cf7fe38ba18b8530a4644"
  ],
  [
    "../test_alpha149_events.py",
    50353,
    "3b9ba51a6c2e8390a34bc33bcb768cc0b844b89c35d033205255da5d04ea25c6"
  ],
  [
    "../test_alpha149_flow.py",
    6927,
    "c1b0001b63d61e92f8032e16f5175b03c5ecff26c2480448cef0ac9cb40fd9dd"
  ],
  [
    "../test_alpha149_observation.py",
    5079,
    "5407d557409df8313ce2d3391d65ec9810b48a0e26572ddd0372bc0337e14fe0"
  ],
  [
    "../../../scripts/direct_app_mobile.cjs",
    4436,
    "4cc6134cc62186adca43742a885dec3d2c76dc87cac31bd5fbaab042b4c25391"
  ],
  [
    "../alpha149_brain_delay.test.cjs",
    12375,
    "3b5c1b9396706d341d2c49b141a7f6fac2ac4b26b3acdce07df0199e9bf9a415"
  ],
  [
    "../alpha149_history_endpoint.test.cjs",
    14295,
    "df1210587cb5a85797191ce2106c0c08d6341604c7cf7606b7ea9d0352d30b9a"
  ],
  [
    "./test_multiple_areas.py",
    3380,
    "b7fdf14ea9ce712ebf7a9e29fca04d7e9d92515d434eae67386c611e94237402"
  ],
  [
    "./test_zone_sessions.py",
    5331,
    "409fb39bd192318761a8a99068887c00383b0fbe7512f8fbfc6fc408dc9d7888"
  ],
  [
    "../../ha_camera.py",
    3524,
    "5c59305742082831dc51157865bf20a457859d7d01bccd0898c46374f911d0c9"
  ],
  [
    "../../ha_insights.py",
    59633,
    "8893a85f46494277b59d139341d1a437aafe74561724bc7915b248e2186c1d62"
  ],
  [
    "../../pilotsuite/web/ha-camera.mjs",
    8422,
    "5f8e00a3ef78e8fd59f117aa0049bcdacead115bcf4904d8111d011fbf5901dd"
  ],
  [
    "../../pilotsuite/web/ha-profile.mjs",
    34697,
    "ab8f2dfac82e6a2766d98c34e55788611332208f37521fb300fbcdb600a1d89d"
  ],
  [
    "../../pilotsuite/web/ha-insights.mjs",
    50815,
    "9ae79cd7c750a00b2ca0fc3737bb59e956f918283a56e7a56ee1dc07408b4fe4"
  ],
  [
    "./test_zone_camera.py",
    4422,
    "d3912107589c6bd90073e22981ca36517513b084dc6f2fd1622dbc3beb4cb0de"
  ],
  [
    "./test_zone_insights.py",
    10707,
    "3bf5fc57cffcadf4713ecf80c410599f22ab576278ff61bc0ed82c9ed6191e91"
  ],
  [
    "./test_rule_starts.py",
    6484,
    "af0e16a366e5bd66da828823a592ec1621bee870e48e71e2df78d14c9546e97b"
  ],
  [
    "./test_rule_revision.py",
    6010,
    "5cc64760685af87caa531b54549380e6ce42148b216cefeade17bc857b646a4a"
  ],
  [
    "../alpha151_views.test.cjs",
    18313,
    "9d4ddd2125a4d830f6a5271c4ed0d5b9edac10b35f03bd522bd041009b701137"
  ],
  [
    "../alpha151_brain.test.cjs",
    11515,
    "b58844e6121033d659cef5787b3c533d77982c46b6ffd0e2ecdbcfebe8cc978e"
  ],
  [
    "../../pilotsuite/web/ha-zone-controls.mjs",
    480136,
    "f40fea5b82739c9b3bc74a0a53d3a941b901c18496aefa8df3746c7b260d3d15"
  ],
  [
    "../../ha_zone_helpers.py",
    40636,
    "1216c2f3426177955725e3d70e3b600220570d9f88efa83db3de168f493b366a"
  ],
  [
    "../../pilotsuite/web/ha-zone-helpers.mjs",
    36455,
    "bea5268efc3ea61ed264956ddeb330bf409cd27d4e5d5b9844b86c2da0ea5b7c"
  ],
  [
    "../test_alpha200_creation_readback.py",
    6881,
    "5e4be1c1db3702f6e7415c42e0f583ed1bd7150ec848ee3a6f0c202202fc5221"
  ],
  [
    "../test_alpha200_thermostat_assignment.py",
    3175,
    "603969766447aaa35ae53b70e7e1ba4756f610bd89492754463c6d016bd7ce78"
  ],
  [
    "../test_alpha200_thermostat_history.py",
    7505,
    "7c172f63b4db6daeebae53b9cd0f397af17f8919dbd2b9ad066d9b82a032b3a5"
  ],
  [
    "../alpha200_thermostat_history.test.cjs",
    2878,
    "ca4794e54d5ebbe17c4d055d8dad12f7e546956e3cbdeaeed986062b71b39be6"
  ],
  [
    "../alpha174_signals.test.cjs",
    27728,
    "0fbfc097bd76dada05aad728dd81518bfa8a640b2a4a2339d151590b57c79bb8"
  ],
  [
    "../test_alpha200_active_effects.py",
    25674,
    "49a0215b8464e5e5b26ec805deb374b0740d57e8a20ebbcd47169fa2a9e58fac"
  ],
  [
    "../test_alpha200_module_helper.py",
    15122,
    "daef5d20ce7814862889db27f3481e6fdb7068f1ad3478944b72a595a6639e99"
  ],
  [
    "../alpha174_modules.test.cjs",
    183576,
    "464da22b6bd37567ea2edc5f9333c225850f1e62110e7b4211837c9cfba1ba71"
  ],
  [
    "../test_alpha166_label_review.py",
    6960,
    "3f392057169fbd436d577d8227d9ca358a6d9429f23c804319df97ef6c1c7720"
  ],
  [
    "../test_alpha200_music_preview.py",
    42789,
    "d240ac9745c28147729875d0b7238b2a181433ad8485de34c810dafcdd3a025c"
  ],
  [
    "../alpha200_soundcloud.test.cjs",
    20793,
    "2b178f2aeb3a6df9f708f19141831ded808cbe17ff6a4213b232597edb2ac9c3"
  ],
  [
    "../test_scene_module_review.py",
    23958,
    "e39dfd1d63a192fd18d3998adc90abb1260a56b1ed7fcbbfbe35c6573420b37b"
  ],
  [
    "../test_alpha200_thermostat_setpoint.py",
    23396,
    "122748ae595c7ff695fa76ea6e93bdb2c9099abc63326a2df4c8ddd50ee753b2"
  ],
  [
    "../test_alpha200_house_context.py",
    28144,
    "32ca8f8acc21e9312ef40f2d6b5dcd6926d1b30248b2e2eccd1c93bfabc55350"
  ],
  [
    "../alpha157_brain_orbit.test.cjs",
    56391,
    "72ddfe2a96e8cb9312f9f7576d265af15de7b8955ed26f0be389cb3107674ad1"
  ],
  [
    "../test_alpha200_media_brain.py",
    7580,
    "b7459d1fe30a81bda3aabf5057abb24cce8369574bb42db2bae77d8102015adf"
  ],
  [
    "../test_alpha200_house_reference_binding.py",
    10738,
    "ac5400c86f38d07f44497f927a97bda52adad211f5d1bb45badfeaaaa2c6f2ff"
  ],
  [
    "../alpha200_house_reference_binding.test.cjs",
    13892,
    "284fa21712ba20560ab12aefecf3ed787b1c5a24159ff182be9b61caac828889"
  ],
  [
    "../alpha161_quick.test.cjs",
    104085,
    "b5c4e850447f2dfb99594bebc0c9480dcfc038a97eda394507c57a0c1fcf2f2b"
  ],
  [
    "../test_alpha200_clock_pair.py",
    30319,
    "8fc6167dffc79a452281d68581c91047567152bd21b8807ef7a0a89e778a5ef4"
  ],
  [
    "../alpha200_clock_pair.test.cjs",
    9521,
    "69fe33be46698f58353a7390838120099786c5fafbd98854d5a66244867da3c4"
  ],
  [
    "../test_alpha200_light_classification.py",
    13190,
    "d15902d33a4ca81c72d65ad26e57ba6541e4eafa0dfd7c89af2b35b8d3719fb1"
  ],
  [
    "../test_alpha200_adaptive_afterrun.py",
    9922,
    "6c785b8bf75b723366d030de927d7369a079b0f680264f8061069d4c38c1fa84"
  ],
  [
    "../test_alpha200_joint_clock_light.py",
    11265,
    "78ea0bd6b0047c618fbf3c9fa049d92235b07679dc2369f90292be9c71314abb"
  ],
  [
    "../test_alpha200_climate_reference.py",
    17946,
    "515b98438750b9d98076e1decc61bad1b12de0c3d9b77142f99d8129b24b54ce"
  ],
  [
    "../../ha_macro_roles.py",
    9597,
    "e33e2ac2c588ddf94049a913e1ae4a315f823ab4bf89a1347a2db84f36cbccf6"
  ],
  [
    "../test_alpha200_macro_review.py",
    8554,
    "c2cb5dfe1fa70d5da91b3fa4c7e061ef0cb4b7844dbc46bc9eb9de52bb0ba9d9"
  ],
  [
    "../../../docs/MACRO_ROLE_REVIEW.md",
    2996,
    "92410e051a5873af401e1d5abb9908d133a32d275e16bf7e34faae37df0f200b"
  ],
  [
    "../alpha200_clock_kelvin.test.cjs",
    9298,
    "3e106e33cb46c8dc7528485b1ac33c8c1a6cfd0adc3b01dc98a11aca8aa7e810"
  ],
  [
    "../test_alpha200_clock_kelvin.py",
    21899,
    "5cce474d5ec9e9aa920a732100a3b003d8fa715bbff03db0603050231f74c66a"
  ],
  [
    "../test_alpha200_zone_climate_history.py",
    9461,
    "abb89fa08ed268ba6f909c8f88112c1113fd3ab3edfd8537f3e2a3b5e0203f4d"
  ],
  [
    "../alpha202_zone_climate_history.test.cjs",
    9082,
    "333b704b56173e303ce04d8aaa4c0dde343faf04c9f72bbe0f0087f972bd435f"
  ],
  [
    "./test_alpha200_timing.py",
    25625,
    "e125404af175b539c157662b0b1982986e7f5a661667890c0ecf07d47ac0947f"
  ],
  [
    "../alpha200_timing.test.cjs",
    21209,
    "1b7e0d4b8e6cdd08a4c3e86e10d252b7e08ab8d5f38218818edb3fe55a230403"
  ],
  [
    "../test_alpha191_trace.py",
    16387,
    "82093238a308d832bae527b045c0258c8f25a9a1f01a8875bbcb1b68a1321cea"
  ],
  [
    "../test_alpha191_run_read.py",
    8669,
    "d561d51c658d64abb38e730d7f3a62d76c49c05d925fbbd3eca2bc8435d29cc3"
  ],
  [
    "../alpha191_trace.test.cjs",
    15080,
    "31db0bfce815ec848eb5e2a1c9068fc26f2527c97d11a7bb2478d5ec10d474e8"
  ],
  [
    "../alpha203_fixed_timer.test.cjs",
    4203,
    "06ecc30eb8b37cf20576eb3d9111da192cd1e4d9d113cdbe3d8ec8cfe435bfaf"
  ],
  [
    "../test_alpha203_fixed_timer.py",
    17042,
    "35825db2a6b83a7af3915d2150d0d9853c21647fdf80beced308a816117e1037"
  ],
  [
    "../../health_view.py",
    18311,
    "df74815d300b4cddfd4205ed99594539244f2e3b70e8d6d183f7bf6f2d4ccd72"
  ],
  [
    "../test_alpha205_health_snapshot.py",
    16100,
    "e7b9be2456ecdd9d10fbd9f580c68e7ab94b623b092415399fac575a81596199"
  ],
  [
    "../test_alpha205_health_view.py",
    26768,
    "8d72701df4756146ea0b96e7e4967d47e35ec6830624c0aa8b1cd5deed711c31"
  ],
  [
    "../test_alpha205_climate_alternatives.py",
    8395,
    "e907021068459ba1f9120014116ec9cf7838296730830d10ccd384709d9f3e6a"
  ],
  [
    "../alpha205_climate_alternatives.test.cjs",
    5066,
    "88d63b61a2c1e7f647c53e0698e0b00907e545b70e8c3c92a0a0d9a2996800a1"
  ],
  [
    "../../network_view.py",
    3282,
    "cd2a4523dda1c0bd9ea7efc4ccb2f11cde7a0a8351dc689a39d6caf9aafb5fe2"
  ],
  [
    "../../pilotsuite/web/ha-network-map.mjs",
    6822,
    "fcfa1376956f7c2dc6e829b04e7af88f6abfc88f744c3aa510c23967dee99e61"
  ],
  [
    "../test_alpha205_network_view.py",
    6517,
    "6bd681bc2bc29954e36c79880b973b2edb85cc57d901eabade5b39a9d72d449f"
  ],
  [
    "../alpha205_native_network_map.test.cjs",
    6591,
    "77d1d8c087ff31d3b7b2b735ba0679dcd672c3e4f0fcc092d2a4ad1705b2a64c"
  ],
  [
    "../test_alpha205_network_snapshot.py",
    4496,
    "99937dfbce2f3d897a17419df0ffc6db828b61ad995fa72028928807f31ccafc"
  ],
  [
    "../../pilotsuite/web/app.js",
    102506,
    "fbf9854df0700eb3fa54bbd0d838fe6e3ce3d1a28a6ec8c007ab65f6e50ae603"
  ],
  [
    "../../pilotsuite/web/workspace.js",
    464201,
    "1ae32f232673093257dc2eb3ebe5fa46b0fd434a57687421b4ee59f123130be4"
  ],
  [
    "../../../scripts/test_project_wiki_browser.cjs",
    9076,
    "09c296e1150fc15c52fb37733f377bdfec49aac99da117d7befcdb0e92aa7b72"
  ],
  [
    "../../../scripts/test_brain_galaxy_browser.cjs",
    35087,
    "bbb70ccac1f30162f8d6ae0782092a8351b999cd9590fcd4039a2745b649b494"
  ],
  [
    "../alpha206_climate_change_review.test.cjs",
    5489,
    "6b3956e6375d1dda8e6fdbbab573693fe081b682a6c39b14beaf82d2dc7b93ac"
  ],
  [
    "../alpha206_climate_membership.test.cjs",
    7496,
    "6bd1404f18d7128af336e4e3422a918a42379a638836220c36cdef42d6ba7139"
  ],
  [
    "../test_alpha206_light_competition.py",
    15609,
    "e00688b711e80f2baace8804d28d2f7eadb84ed24a6635eceb8d1c499a38922d"
  ],
  [
    "../test_alpha206_group_roster_effects.py",
    8056,
    "97a6041388d6bf2fa64ea8326baa5b7f8f31dc8eda7fb8afa098d159a42b5258"
  ],
  [
    "../test_alpha206_multiroom_guard.py",
    7854,
    "b4fed2979b70d030b1eb4a9bfda375e74a96d2f2b803032111e6ffc43e713a97"
  ],
  [
    "../alpha206_multiroom_guard.test.cjs",
    3220,
    "765bd5f7573949c97e1342ef42df958b8b0b748c53a77aa799eed21e6f662f7e"
  ],
  [
    "../../pilotsuite/web/ha-room-pilot.mjs",
    25849,
    "9049066786789651d7de2aa74ad474066b4531309946d28562b24a0e246a9248"
  ],
  [
    "../alpha206_room_brain.test.mjs",
    13632,
    "6ec17eece30e18288fb6e4db2958071495eb21de344fdacb987a5fe29328830b"
  ],
  [
    "../alpha206_room_pilot_ui.test.cjs",
    13271,
    "1fd20c7f22633519a4b2b7caebb7f11e9b4cc0fd4892732ea2df861610ae77ab"
  ],
  [
    "../dashboard_room_boundaries.test.cjs",
    879,
    "6b944773e248973355b22c970f67b71702c9d3db32007bde3bbc72bf9747e29d"
  ],
  [
    "../dashboard_rooms.test.cjs",
    4123,
    "bb30ab4765bcd27d2308dfeecf97b27b936ab5d27b4be41485cd4a2158425939"
  ],
  [
    "../fixture_dashboard_rooms.py",
    5272,
    "5e0d25bcd1962bd126dded10a0bd87c0b504095e41aaa27189021f4f293848a9"
  ],
  [
    "../fixture_room_projection.py",
    6908,
    "563582ea27b606bee0741a6892350d59328e2f3e62bfcf427d77600b4a105203"
  ],
  [
    "../room_projection.test.cjs",
    5384,
    "98a5e3e7e01b052cdc46226cea615f82f2f2411351339248748a22133c9c6d57"
  ],
  [
    "../test_alpha206_room_pilot_guard.py",
    13172,
    "fce668a13fd347c23c460469f0cf2c6163d03b9b3687609d9a860cb1f37aaf2a"
  ],
  [
    "../test_alpha206_room_pilot_route_guard.py",
    9571,
    "11192762275e22c9f9035698985cd8096dc74b48c085cb8ff0364b5a948721b8"
  ],
  [
    "../test_dashboard_room_boundaries.py",
    1812,
    "ec6365f8344ed599ba60523329e0bd1c9c919dc5f989a0fdb8072a1a546aec82"
  ],
  [
    "../test_dashboard_rooms.py",
    8048,
    "c30a1cc11852070626507f732a84bb041e0aed29d4644375fd53225f4fa8be92"
  ],
  [
    "../test_room_projection.py",
    5564,
    "e0907542a5b270ffa92110e5ed48a9cb36feacc0f266a13814067e9cd56b9408"
  ],
  [
    "../dashboard_room_followup.test.cjs",
    1352,
    "07ebce959dfc49d028307ad8e3d7d5cba4341fd592c3a346d1a0f644c6f479be"
  ],
  [
    "../dashboard_room_metric_followup.test.cjs",
    4139,
    "0aa23b413d48470544e81e140d1becfe6c389f26ca59a61d5ab7886a35aa2d14"
  ],
  [
    "../test_dashboard_room_followup.py",
    6302,
    "66873c83a7e46783364fe10e3611f0855587799514d3da1f652ca37675b5cd33"
  ],
  [
    "../test_dashboard_room_metric_followup.py",
    1888,
    "18d6cff0efebabea76931352b960bdfe0892e22e30e048ccd5b114b7ce450c62"
  ]
];
const texts = new Map();
for (const [file, bytes, sha] of pins) {
  const b = readFileSync(new URL(file, import.meta.url));
  assert.equal(b.length, bytes, file);
  assert.equal(createHash('sha256').update(b).digest('hex'), sha, file);
  texts.set(file, b.toString('utf8'));
}
assert.equal(pins.length, 440);

// Existing same-app web ES import strings stay relative. This checks only
// the declared URL arithmetic at an invented non-root path, not HA ingress,
// network accessibility, asset delivery or actual browser navigation.
const siblingImports = [
  ["ha-member.mjs","./zone-device-inventory-visual.mjs"],
  ["ha-zone-controls.mjs","./ha-zone-data.mjs"],
  ["ha-zone-controls.mjs","./ha-room-pilot.mjs"],
  ["ha-presentation.mjs","./ha-room-pilot.mjs"],
  ["ha-zone-controls.mjs","./ha-member.mjs"],
  ["ha-zone-controls.mjs","./ha-actions.mjs"],
  ["ha-presentation.mjs","./rule-flow-visual.mjs"],
  ["ha-presentation.mjs","./ha-zone-controls.mjs"],
  ["ha-presentation.mjs","./ha-profile.mjs"],
  ["ha-presentation.mjs","./ha-camera.mjs"],
  ["ha-presentation.mjs","./ha-insights.mjs"],
  ["ha-presentation.mjs","./brain-scene-renderer.mjs"],
  ["ha-actions.mjs","./ha-profile.mjs"],
  ["ha-insights.mjs","./ha-actions.mjs"],
  ["ha-insights.mjs","./ha-member.mjs"],
  ["ha-camera.mjs","./ha-actions.mjs"],
  ["ha-camera.mjs","./ha-member.mjs"],
  ["ha-profile.mjs","./ha-member.mjs"],
  ["start.js","./bootstrap.mjs"],
  ["brain-scene-renderer.mjs","./brain-atlas.mjs"],
  ["brain-scene-renderer.mjs","./ha-room-pilot.mjs"],
  ["brain-scene-renderer.mjs","./brain-orbit.mjs"],
  ["bootstrap.mjs","./ha-actions.mjs"],
  ["ha-presentation.mjs","./ha-actions.mjs"],
  ["ha-presentation.mjs","./ha-rules.mjs"],
  ["ha-rules.mjs","./ha-actions.mjs"],
  [
    "passive-presentation-entry.mjs",
    "./brain-scene-renderer.mjs"
  ],
  [
    "brain-scene-renderer.mjs",
    "./brain-semantic-mesh.mjs"
  ],
  [
    "passive-presentation-entry.mjs",
    "./house-overview-renderer.mjs"
  ],
  [
    "passive-presentation-entry.mjs",
    "./brain-scene-bridge.mjs"
  ],
  [
    "passive-presentation-entry.mjs",
    "./zone-module-view-lifecycle.mjs"
  ],
  [
    "passive-presentation-entry.mjs",
    "./zone-module-pane-mount.mjs"
  ],
  ["bootstrap.mjs", "./ha-presentation.mjs"],
  ["ha-presentation.mjs", "./ha-member.mjs"],
  ["ha-presentation.mjs", "./ha-zone-data.mjs"],
  ["ha-presentation.mjs", "./passive-presentation-entry.mjs"],
  ["ha-presentation.mjs", "./stock-selected-zone-pane.mjs"],
  ["ha-presentation.mjs", "./brain-semantic-mesh.mjs"],
  ["ha-zone-data.mjs", "./stock-scope-aliases.mjs"],
  ["selected-zone-device-content.mjs", "./zone-role-reference.mjs"],
  [
    "house-overview-renderer.mjs",
    "./module-detail-renderer.mjs"
  ],
  [
    "module-detail-renderer.mjs",
    "./rule-flow-visual.mjs"
  ],
  [
    "native-zone-snapshot.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "zone-module-composition.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "zone-module-composition.mjs",
    "./passive_rule_flow.mjs"
  ],
  [
    "zone-module-composition.mjs",
    "./module_parameter_display.mjs"
  ],
  [
    "zone-module-composition.mjs",
    "./module-detail-renderer.mjs"
  ],
  [
    "zone-module-composition.mjs",
    "./w08-learning-attachment.mjs"
  ],
  [
    "zone-module-pane-mount.mjs",
    "./native-zone-snapshot.mjs"
  ],
  [
    "zone-module-pane-mount.mjs",
    "./zone-module-composition.mjs"
  ],
  [
    "app-read-view.mjs",
    "./house-state-overview.mjs"
  ],
  [
    "app-read-view.mjs",
    "./measurement-history-projection.mjs"
  ],
  [
    "app-read-view.mjs",
    "./template_offer.mjs"
  ],
  [
    "app-read-view.mjs",
    "./styx-module-context.mjs"
  ],
  [
    "app-read-view.mjs",
    "./zone-native-inventory.mjs"
  ],
  [
    "module-parameter-draft.mjs",
    "./module_parameter_display.mjs"
  ],
  [
    "zone-module-view-lifecycle.mjs",
    "./zone-module-pane-mount.mjs"
  ],
  [
    "selected-zone-pane-assembly.mjs",
    "./selected-zone-layout-preview.mjs"
  ],
  [
    "selected-zone-device-content.mjs",
    "./zone-device-inventory.mjs"
  ],
  [
    "selected-zone-device-content.mjs",
    "./zone-device-inventory-visual.mjs"
  ],
  [
    "selected-zone-device-content.mjs",
    "./stock-report-value-correspondence.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./stock-zone-host-input.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./native-zone-snapshot.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./zone-module-composition.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./app-read-view.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./selected-zone-pane-assembly.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./stock-report-value-correspondence.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./selected-zone-device-content.mjs"
  ],
  [
    "module-detail-renderer.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "zone-native-inventory.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "app-read-view.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "measurement-history-projection.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "house-state-overview.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "zone-device-inventory.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "styx-module-context.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "house-overview-renderer.mjs",
    "./zone-role-reference.mjs"
  ],
  [
    "native-helper-module-card.mjs",
    "./native-helper-metadata-visual.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./native-helper-metadata.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./native-helper-module-card.mjs"
  ],
  [
    "stock-zone-host-input.mjs",
    "./stock-report-value-correspondence.mjs"
  ],
  [
    "zone-device-inventory-visual.mjs",
    "./zone-device-inventory.mjs"
  ],
  [
    "zone-module-view-lifecycle.mjs",
    "./stock-selected-zone-pane.mjs"
  ],
  [
    "house-overview-renderer.mjs",
    "./zone-native-inventory.mjs"
  ],
  [
    "zone-device-inventory-visual.mjs",
    "./measurement-history-projection.mjs"
  ],
  [
    "stock-selected-zone-pane.mjs",
    "./module-template-offer-card.mjs"
  ],
  [
    "zone-module-composition.mjs",
    "./module-parameter-draft.mjs"
  ],
  [
    "styx-module-context.mjs",
    "./measurement-history-projection.mjs"
  ]
];
const syntheticWeb = new URL('https://example.invalid/synthetic-non-root/app/web/');
for (const [entry, specifier] of siblingImports) {
  assert.ok(specifier.startsWith('./'));
  const target = specifier.slice(2);
  assert.ok(texts.has('../../pilotsuite/web/'+entry));
  assert.ok(texts.has('../../pilotsuite/web/'+target));
  assert.equal(new URL(specifier, new URL(entry, syntheticWeb)).href,
    new URL(target, syntheticWeb).href);
}

// Preserve the original runner's two exact synthetic fixture adapters. They
// are fixed pinned test-only code, not any user/household data or product API.
const commonJson = texts.get('./w08_common_dto_fixture.json');
const w08Json = texts.get('./fixtures/w08-attachment-fixtures.json');
const hostJson = texts.get('./fixtures/native-common-interop-fixture.json');
const freshW08 = () => JSON.parse(w08Json);
const freshHost = () => JSON.parse(hostJson);
const bridge = texts.get('./fixtures/w08_common_dto_fixture_bridge.mjs');
const printed = [];
const baseline = new Function('projectZoneRoleReferences','console',bridge+'\nreturn baseline;')(Z.projectZoneRoleReferences,{log:v=>printed.push(v)});
assert.equal(printed.length,1);
assert.deepEqual(JSON.parse(printed[0]),JSON.parse(commonJson));
const n3Text = texts.get('./fixtures/n3-declared-coverage-reference.js');
const describeCoverage = new Function(n3Text+'\nreturn beschreibeFiktiveVorlagenlage;')();
const projectZoneRoleReferences = Z.projectZoneRoleReferences;
const {composeZoneModuleView, composeProjectedZoneModuleView} = composer;
const {projectNativeZoneSnapshot} = host;

// Original ordinary test registrations (exact modules; current corrected pins).
registerZoneRoleReferenceTests(Z);
registerRuleFlowTests(projectRuleFlow);
registerModuleParameterTests(projectModuleParameters);
registerModuleDetailTests(renderModuleDetail,projectRuleFlow);
registerSharedModuleIntegrationTest({projectZoneRoleReferences,projectRuleFlow,projectModuleParameters,renderModuleDetail});
registerW08ModuleLearningIntegrationTest({attachW08LearningResult,projectRuleFlow,projectModuleParameters,renderModuleDetail,fixture:freshW08()});
registerZoneModuleCompositionTest(composer,freshW08(),{
  projectNativeZoneSnapshot,nativeFixture:freshHost(),
  composerSource:texts.get('../../pilotsuite/web/zone-module-composition.mjs')
});
registerW08AttachmentTests(attachW08LearningResult,freshW08());
registerHouseStateTests(projectZoneRoleReferences,projectHouseState);
registerTemplateOfferTests(projectTemplateOffer,projectZoneRoleReferences,describeCoverage);
registerStyxContextTests({projectZoneRoleReferences,projectRuleFlow,attachW08LearningResult,projectStyxModuleContext,baseline,fixture:freshW08()});
registerMeasurementHistoryTests(projectZoneRoleReferences,projectMeasurementHistory);
registerNativeZoneTests(projectNativeZoneSnapshot,projectZoneRoleReferences,commonJson);

// Current exact additive source/test registrations, no reimplemented tests.
registerGraphV3ComposerRebindTests(composer,host,freshHost(),freshW08());
registerModulePaneMountTests({mountZoneModulePane,hostFixture:freshHost(),w08Fixture:freshW08()});
registerMountOwnKeyRegressionTests({mountZoneModulePane,hostFixture:freshHost(),w08Fixture:freshW08()});
registerAppReadViewTests(composeZoneModuleView,composeAppReadView,freshW08(),
  composeAppReadViewV1,composeProjectedZoneModuleView,projectZoneRoleReferences);
registerZoneNativeInventoryTests(projectZoneRoleReferences,projectRuleFlow,projectZoneNativeInventory);
registerModuleParameterDraftTests({projectModuleParameterDraft,projectModuleParameters});
registerRuleFlowGraphTests(renderRuleFlowGraph,projectRuleFlow);
registerRuleFlowCompositionTest({
  composeProjectedZoneModuleView,projectNativeZoneSnapshot,
  hostFixture:freshHost(),w08Fixture:freshW08(),
  visualFixture:JSON.parse(texts.get('./fixtures/rule-flow-visual-fixture.json')),
  testTools:moduleDetailDomTestTools
});
registerZoneModuleViewLifecycleTests({createZoneModuleViewLifecycle,
  hostFixture:freshHost(),w08Fixture:freshW08()});

// Exact existing ordinary device inventory registrar, actual shared Host/W02.
registerZoneDeviceInventoryTests(projectNativeZoneSnapshot,projectZoneRoleReferences,projectZoneDeviceInventory);

// The sealed original AppV2 test fixture excerpts are one shared pinned
// test-only module. Both existing author and independently re-qualified
// Brain registrars consume the actual current AppV2 objects. Do not register
// the older geometry-only scaffold as current App integration.
const brainAppFactory = makeBrainAppFixtureFactory(
  composeProjectedZoneModuleView,composeAppReadView,projectZoneRoleReferences,freshW08());
const brainProvided = brainAppFactory({native:true});
const brainOmitted = brainAppFactory({native:false});
assert.equal(brainProvided.schema,'pilotsuite.passive-app-view/2');
assert.equal(brainProvided.nativeInventories.status,'provided');
assert.equal(brainOmitted.nativeInventories.status,'not_provided');
const actualScene = JSON.stringify(projectBrainScene(brainProvided,makeSceneLayout()))+'\n';
assert.equal(Buffer.byteLength(actualScene),15947);
assert.equal(createHash('sha256').update(actualScene).digest('hex'),
  '26e7cf4879b3b2506670ac220e145a1ce5685c993baf4803842c09e840d33746');
registerIndependentSceneCheck({scene:projectBrainScene,composeApp:composeAppReadView,
  provided:brainProvided,omitted:brainOmitted,makeLayout:makeSceneLayout});
registerActualSceneAppTests(projectBrainScene,({native=true}={})=>native?brainProvided:brainOmitted);

// One shared exact fully fictional registry-shaped fixture; the existing
// author/independent contract checks use actual Host and Device projectors.
// Separate parse per registrar preserves existing test isolation, same JSON.
const registryFixtureJson = texts.get('./fixtures/registry-shaped-caller-fixture.json');
registerRegistryCallerFixtureTests(projectNativeZoneSnapshot,projectZoneDeviceInventory,JSON.parse(registryFixtureJson));
registerIndependentRegistryCallerChecks(projectNativeZoneSnapshot,projectZoneDeviceInventory,JSON.parse(registryFixtureJson));


// Original independently reviewed House display checks on the current
// exact sources. Seven plus three ordinary author registrations. The two exact existing
// independent functions execute their assertions directly; they are not
// fabricated extra Node test-method counts.
registerHouseOverviewTests({compose:composeZoneModuleView,app:composeAppReadView,render:renderHouseOverview});
registerHousePresenceConsistencyTests({compose:composeZoneModuleView,app:composeAppReadView,render:renderHouseOverview});
runIndependentHouseOverview({composeZoneModuleView,composeAppReadView,renderHouseOverview});
runPresenceGuardV2({composeZoneModuleView,composeAppReadView,renderHouseOverview});

// The exact original layout planner already exists in base main at its
// canonical path. This is a separate pinned test reference, not a selected
// new runtime path or second product planner. Reuse its exact CommonJS-style
// UMD body in the same realm, just as the reviewed author and independent tests.
const nativeLayoutText = texts.get('../../pilotsuite/web/native-habitus-layout.js');
assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(nativeLayoutText)+'\0').update(nativeLayoutText).digest('hex'),
  'a585b6154f97686a4d169845ae24787952703691');
const nativeLayoutModule = {exports:{}};
compileFunction(nativeLayoutText,['module'])(nativeLayoutModule);
const existingNativeLayoutPlan = nativeLayoutModule.exports.plan;
assert.equal(typeof existingNativeLayoutPlan,'function');
registerSelectedZoneLayoutTests({preview:planSelectedZoneLayout,plan:existingNativeLayoutPlan,
  appView:brainAppFactory({native:true})});
registerIndependentSelectedZoneLayout({preview:planSelectedZoneLayout,plan:existingNativeLayoutPlan,
  provided:brainAppFactory({native:true}),omitted:brainAppFactory({native:false})});

// The pane assembly needs the exact previously reviewed ownerDocument/nodeType
// and append-count extension of the *same* original shared test-only factory.
// Derive its specific three literal DOM-shim changes in memory, check exact
// bytes and inverse, and do not materialize a duplicate fixture module.
const originalPaneFactoryText = texts.get('./fixtures/brain-scene-app-fixture.mjs');
const paneFixtureChanges = [["constructor(tagName){this.tagName=tagName;this.className='';this.parentNode=null;","constructor(tagName,document){this.tagName=tagName;this.className='';this.parentNode=null;this.ownerDocument=document;this.nodeType=1;"],["append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}","append(...nodes){this.ownerDocument.appendCalls.push({parent:this,nodes:nodes.slice()});for(const node of nodes){assert.equal(node.parentNode,null);assert.strictEqual(node.ownerDocument,this.ownerDocument);node.parentNode=this;this.children.push(node);}}"],["const created=[];\n  return {created,createElement(tagName){const row=new Element(tagName);created.push(row);return row;}};","const created=[],appendCalls=[];\n  return {created,appendCalls,createElement(tagName){const row=new Element(tagName,this);created.push(row);return row;},querySelector(){throw Error('No global lookup');}};"]];
let adaptedPaneFactoryText = originalPaneFactoryText;
for (const [before,after] of paneFixtureChanges) {
  assert.equal(adaptedPaneFactoryText.split(before).length,2);
  adaptedPaneFactoryText = adaptedPaneFactoryText.replace(before,after);
}
let reversedPaneFactory = adaptedPaneFactoryText;
for (const [before,after] of paneFixtureChanges.slice().reverse()) {
  assert.equal(reversedPaneFactory.split(after).length,2);
  reversedPaneFactory = reversedPaneFactory.replace(after,before);
}
assert.equal(reversedPaneFactory,originalPaneFactoryText);
assert.equal(Buffer.byteLength(adaptedPaneFactoryText),9037);
assert.equal(createHash('sha256').update(adaptedPaneFactoryText).digest('hex'),
  '34bf880e028193f1a3ee6cc1005e223dd1f5a0fa52524c73ff94a6fe997eeaf4');
const paneFixtureModule = await import('data:text/javascript;base64,'+Buffer.from(adaptedPaneFactoryText).toString('base64'));
const paneFixtureFactory = paneFixtureModule.makeFactory(
  composeProjectedZoneModuleView,composeAppReadView,projectZoneRoleReferences,freshW08());
registerSelectedZonePaneAssemblyTests({assemble:assembleSelectedZonePane,preview:planSelectedZoneLayout,
  plan:existingNativeLayoutPlan,factory:paneFixtureFactory});
checkAssembly({assemble:assembleSelectedZonePane,preview:planSelectedZoneLayout,
  plan:existingNativeLayoutPlan,factory:paneFixtureFactory});

// Ordinary supplied Stock-shaped DTO only. The actual existing Host and W02
// are consumed. No Stock producer access or real state acquisition.
registerStockHostInputTests(prepareStockZoneHostInput,projectNativeZoneSnapshot,projectZoneRoleReferences);
registerIndependentStockHostInput({prepare:prepareStockZoneHostInput,host:projectNativeZoneSnapshot,w02:projectZoneRoleReferences});

// Current Device Visual V2 and one exact historical V1 comparator in tests
// only. The original factory is shared by both author registrars. The older
// independent oracle's four previous HOLD demonstrations now check V2; its
// synchronous eight checks are separate from registered Node test counts.
const visualInventoryFactory = createInventoryFactory(projectNativeZoneSnapshot,projectZoneDeviceInventory,
  hostileLabel,hostileTarget);
runIndependentDeviceVisual({projectNativeZoneSnapshot,projectZoneDeviceInventory,renderZoneDeviceInventory});
registerDeviceInventoryVisualTests(renderZoneDeviceInventory,visualInventoryFactory);
registerVisualNarrowCorrectionTests(renderZoneDeviceInventoryV1Comparator,renderZoneDeviceInventory,
  visualInventoryFactory);
registerIndependentVisualV2Tests(projectNativeZoneSnapshot,projectZoneDeviceInventory,
  renderZoneDeviceInventoryV1Comparator,renderZoneDeviceInventory);

// Exact ordinary W04 synthetic JSON is used once per registrar by separate
// parsing to preserve fixture isolation. Original ten author methods now
// actually pass on V4, plus four independently verified current V4 methods.
// Historical V3 is not loaded or executed.
const w04CallerFixtureJson = texts.get('./fixtures/w04-shared-caller-fixture.json');
registerW04CallerFixtureTests(projectNativeZoneSnapshot,composeProjectedZoneModuleView,projectRuleFlow,
  projectModuleParameters,JSON.parse(w04CallerFixtureJson));
checkW04(projectNativeZoneSnapshot,composeProjectedZoneModuleView,JSON.parse(w04CallerFixtureJson),'V4');


// Exact ordinary independently qualified ScopeAlias identity assembly.
// Fixture declarations only: the actual native registry producer and genuine
// stable label mapping, revision and snapshot context remain outside this run.
registerStockScopeAliasTests(prepareStockScopeAliases,prepareStockZoneHostInput,projectNativeZoneSnapshot);
registerIndependentScopeAliasTests(prepareStockScopeAliases,prepareStockZoneHostInput,projectNativeZoneSnapshot);

// Same selected Stock/W02 and actual Inventory/Visual; DeviceContent V2
// uses the single extracted current correspondence helper, not a second formatter.
registerSelectedDeviceContentTests(prepareStockZoneHostInput,projectNativeZoneSnapshot,prepareSelectedZoneDeviceContent);

// The original shared W04/Brain fixture is already pinned and adapted above
// in memory. Add only its exact sealed test-only accessors for the relevant
// existing fixture methods. No duplicate factory source or real caller.
const verticalFixtureAccessBefore = "return ({native=true}={})=>{const pair=projectedPair(),[a,b]=pair.map(x=>x.view);return composeAppReadView({snapshot_id:SNAP,zoneViews:[a,b],...(native?{nativeInventoryRequests:[inventoryRequest(a,b,'native-a'),inventoryRequest(b,a,'native-b')]}:{})});};";
const verticalFixtureAccessAfter = "const factory=({native=true}={})=>{const pair=projectedPair(),[a,b]=pair.map(x=>x.view);return composeAppReadView({snapshot_id:SNAP,zoneViews:[a,b],...(native?{nativeInventoryRequests:[inventoryRequest(a,b,'native-a'),inventoryRequest(b,a,'native-b')]}:{})});};\nreturn {factory,inputFixture,documentFixture};";
assert.equal(adaptedPaneFactoryText.split(verticalFixtureAccessBefore).length,2);
const verticalFixtureAccessText = adaptedPaneFactoryText.replace(verticalFixtureAccessBefore,verticalFixtureAccessAfter);
assert.equal(verticalFixtureAccessText.replace(verticalFixtureAccessAfter,verticalFixtureAccessBefore),adaptedPaneFactoryText);
assert.equal(Buffer.byteLength(verticalFixtureAccessText),9091);
assert.equal(createHash('sha256').update(verticalFixtureAccessText).digest('hex'),
  '6a0cd1311d911958136d7ea9fd7d318af2676ac2f1844e49211cc2e1a86ff71c');
const verticalFixtureModule = await import('data:text/javascript;base64,'+Buffer.from(verticalFixtureAccessText).toString('base64'));
const verticalFixtureComputedW08=freshW08();
const verticalFixture = verticalFixtureModule.makeFactory(
  composeProjectedZoneModuleView,composeAppReadView,projectZoneRoleReferences,verticalFixtureComputedW08);

// The single current selected vertical is exercised by every prior
// registration. Historical V1/V2 comparators are test-only path adaptations,
// not parallel runtime panes; the original formatter regressions run again.
registerStockSelectedVerticalTests({vertical:composeSelectedStockZonePane,prepare:prepareStockZoneHostInput,
  host:projectNativeZoneSnapshot,composeProjected:composeProjectedZoneModuleView,plan:existingNativeLayoutPlan,fixture:verticalFixture});
registerSharedFormatterCorrespondenceTests({v1:stockSelectedV1Comparator,v2:composeSelectedStockZonePane,
  prepare:prepareStockZoneHostInput,host:projectNativeZoneSnapshot,plan:existingNativeLayoutPlan,
  fixture:verticalFixture,corresponds:stockReportValueCorresponds});
registerOptionalDevicesVerticalTests({v2:stockSelectedV2Comparator,v3:composeSelectedStockZonePane,
  fixture:verticalFixture,plan:existingNativeLayoutPlan});
registerIndependentOptionalDevices({vertical:composeSelectedStockZonePane,host:projectNativeZoneSnapshot,
  prepare:prepareStockZoneHostInput,composeProjected:composeProjectedZoneModuleView,plan:existingNativeLayoutPlan,
  fixture:verticalFixture,computed:freshW08()});

// All native helper metadata and its optional passive visual use the single
// exact original synthetic W04 JSON. Existing graphs, configured parameters
// and actual W02 report identities are not offered as recreated input.
registerNativeHelperMetadataTests(projectNativeHelperMetadata,projectNativeZoneSnapshot,
  projectRuleFlow,projectModuleParameters,JSON.parse(w04CallerFixtureJson));
registerIndependentNativeHelperTests(projectNativeHelperMetadata,projectNativeZoneSnapshot,
  projectRuleFlow,projectModuleParameters,JSON.parse(w04CallerFixtureJson));
registerNativeHelperMetadataVisualTests(renderNativeHelperMetadata,projectNativeHelperMetadata,
  projectNativeZoneSnapshot,composeProjectedZoneModuleView,JSON.parse(w04CallerFixtureJson));
registerIndependentNativeHelperVisual({render:renderNativeHelperMetadata,project:projectNativeHelperMetadata,
  host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,fixture:JSON.parse(w04CallerFixtureJson)});

// New exact anchor, reader and existing same-card helper registrations. All
// historical comparison imports above are under fixtures only. The ordinary
// current runtime sources are imported once from their canonical paths; no
// old result, method count or pass is credited by this registrar.
registerPresenceAnchorCoreTests(oldHostV1, oldW02V2.projectZoneRoleReferences, projectNativeZoneSnapshot, projectZoneRoleReferences, Z.resolveNativeAnchorOccupancy, freshHost(), commonJson);
registerIndependentAnchorCore(oldHostV1,oldW02V2.projectZoneRoleReferences,projectNativeZoneSnapshot,projectZoneRoleReferences,Z.resolveNativeAnchorOccupancy,freshHost(),commonJson);
registerCanonicalAnchorResolverV4Tests(hostV3TestComparator,oldW02V3.resolveNativeAnchorOccupancy,projectNativeZoneSnapshot,Z.resolveNativeAnchorOccupancy,freshHost());
registerAnchorConsumerTests({oldHost:oldHostV1,host:projectNativeZoneSnapshot,resolve:Z.resolveNativeAnchorOccupancy,oldCompose:oldComposeV4,compose:composeProjectedZoneModuleView,oldInventory:oldNativeInventoryV1,inventory:projectZoneNativeInventory,fixture:JSON.parse(w04CallerFixtureJson),domTools:moduleDetailDomTestTools});
registerAnchorAppIntegration({oldHost:oldHostV1,host:projectNativeZoneSnapshot,oldCompose:oldComposeV4,compose:composeProjectedZoneModuleView,oldApp:oldAppV2,app:composeAppReadView,resolve:Z.resolveNativeAnchorOccupancy,fixture:freshHost(),computedW08:freshW08(),domTools:moduleDetailDomTestTools});
registerIndependentAnchorApp({oldHost:oldHostV1,host:projectNativeZoneSnapshot,oldCompose:oldComposeV4,compose:composeProjectedZoneModuleView,oldApp:oldAppV2,app:composeAppReadView,resolve:Z.resolveNativeAnchorOccupancy,render:renderModuleDetail,inventory:projectZoneNativeInventory,fixture:freshHost(),computed:freshW08(),domTools:moduleDetailDomTestTools});
registerNativeAnchorConsumersTests({host:projectNativeZoneSnapshot,resolve:Z.resolveNativeAnchorOccupancy,house:projectHouseState,inventory:projectZoneDeviceInventory,renderDevice:renderZoneDeviceInventory,styx:projectStyxModuleContext,graph:projectRuleFlow,fixture:freshHost()}); registerNativeAnchorHouseOverviewTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,renderOverview:renderHouseOverview,fixture:freshHost()});
registerIndependentAnchorDirectConsumers({oldHost:oldHostV1,host:projectNativeZoneSnapshot,oldHouse:oldHouseV2,house:projectHouseState,oldInventory:oldDeviceInventoryV1,inventory:projectZoneDeviceInventory,oldStyx:oldStyxV1,styx:projectStyxModuleContext,renderDevice:renderZoneDeviceInventory,graph:projectRuleFlow,attachLearning:attachW08LearningResult,fixture:freshHost(),computed:freshW08()});
registerIndependentHouseAnchorOverview({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,oldOverview:oldHouseOverviewV2,overview:renderHouseOverview,resolve:Z.resolveNativeAnchorOccupancy,fixture:freshHost(),domTools:moduleDetailDomTestTools});
registerPresenceAnchorReaderCompatibility({oldHost:oldHostV1,newHost:projectNativeZoneSnapshot,historyOld:oldHistoryV1,historyNew:projectMeasurementHistory,templateOffer:projectTemplateOffer,attachLearning:attachW08LearningResult,commonFixture:freshHost(),computed:freshW08()});
registerIndependentReaderCompatibility({oldHost:oldHostV1,newHost:projectNativeZoneSnapshot,historyOld:oldHistoryV1,historyNew:projectMeasurementHistory,templateOffer:projectTemplateOffer,attachLearning:attachW08LearningResult,resolve:Z.resolveNativeAnchorOccupancy,commonFixture:freshHost(),computed:freshW08()});
registerNativeHelperModuleCardIntegrationTests({append:appendNativeHelperMetadataToModuleCard,render:renderNativeHelperMetadata,project:projectNativeHelperMetadata,host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,fixture:JSON.parse(w04CallerFixtureJson),oldRender:designV13OldHelper});
registerIndependentHelperCard({append:appendNativeHelperMetadataToModuleCard,render:renderNativeHelperMetadata,project:projectNativeHelperMetadata,host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,fixture:JSON.parse(w04CallerFixtureJson)});
registerScopeAliasVerticalTests({v3:stockSelectedV3Comparator,v4:composeSelectedStockZonePane,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,plan:existingNativeLayoutPlan});
registerIndependentAlias({vertical:composeSelectedStockZonePane,host:projectNativeZoneSnapshot,prepare:prepareStockZoneHostInput,prepareAliases:prepareStockScopeAliases,composeProjected:composeProjectedZoneModuleView,plan:existingNativeLayoutPlan,fixture:verticalFixture,computed:freshW08()});
registerNativeHelperVerticalTests({v4:stockSelectedV4Comparator,v5:composeSelectedStockZonePane,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan});
registerIndependentHelperPaneV5Tests(stockSelectedV4Comparator,composeSelectedStockZonePane,prepareStockScopeAliases,existingNativeLayoutPlan,JSON.parse(w04CallerFixtureJson));
registerNativeAnchorVerticalTests({v5:stockSelectedV5Comparator,v6:composeSelectedStockZonePane,prepareAliases:prepareStockScopeAliases,resolveOccupancy:Z.resolveNativeAnchorOccupancy,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan});
registerIndependentSelectedAnchorV6({v5:stockSelectedV5Comparator,v6:composeSelectedStockZonePane,prepareAliases:prepareStockScopeAliases,resolveOccupancy:Z.resolveNativeAnchorOccupancy,common:freshHost(),w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan});

// New exact focused author and independently reviewed ordinary provenance
// registrations only. All previous registered tests execute on current sources;
// exact historical V7 comparators are bound solely under test fixtures.
registerNativeObservationHandoffTests({v6:stockSelectedV6Comparator,v7:composeSelectedStockZonePane,prepareOld:stockHostV1Comparator,prepare:prepareStockZoneHostInput,deviceOld:deviceContentV2Comparator,device:prepareSelectedZoneDeviceContent,host:projectNativeZoneSnapshot,prepareAliases:prepareStockScopeAliases,resolveOccupancy:Z.resolveNativeAnchorOccupancy,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan});
registerIndependentObservationHandoff({oldPrepare:stockHostV1Comparator,prepare:prepareStockZoneHostInput,oldVertical:stockSelectedV6Comparator,vertical:composeSelectedStockZonePane,oldDevice:deviceContentV2Comparator,device:prepareSelectedZoneDeviceContent,host:projectNativeZoneSnapshot,aliases:prepareStockScopeAliases,resolve:Z.resolveNativeAnchorOccupancy,plan:existingNativeLayoutPlan,w04:JSON.parse(w04CallerFixtureJson)});

// F1 ordinary successor: exact focused registrations only. All previous
// source/test checks and prior registrations retained. Test-only comparator
// modules are not production imports. Physical run remains separate.
registerVoluntaryHouseProfileTests({projectZoneRoleReferences,priorHouse:priorHouseV8,currentHouse:projectHouseState});
registerIndependentHouseProfile({host:projectNativeZoneSnapshot,oldHouse:priorHouseV8,house:projectHouseState,fixture:freshHost()});
registerStyxDocumentReferenceTests({oldStyx:priorStyxV8,newStyx:projectStyxModuleContext,host:projectNativeZoneSnapshot,ruleFlow:projectRuleFlow,attachLearning:attachW08LearningResult,commonFixture:freshHost(),computed:freshW08()});
registerIndependentStyxDocumentProvenance({oldStyx:priorStyxV8,newStyx:projectStyxModuleContext,host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,commonFixture:freshHost(),computed:freshW08()});
registerCameraPreviewMetadataTests({host:projectNativeZoneSnapshot,inventory:projectZoneDeviceInventory,visual:renderZoneDeviceInventory,fixture:freshHost()});
registerCameraPreviewLegacyEquivalence({host:projectNativeZoneSnapshot,inventory:projectZoneDeviceInventory,visual:renderZoneDeviceInventory,oldInventory:priorDeviceInventoryV8,oldVisual:priorDeviceVisualV8,fixture:freshHost()});
registerIndependentCameraReview({prepareStock:prepareStockZoneHostInput,host:projectNativeZoneSnapshot,inventory:projectZoneDeviceInventory,visual:renderZoneDeviceInventory,oldInventory:priorDeviceInventoryV8,oldVisual:priorDeviceVisualV8,prepareDevice:prepareSelectedZoneDeviceContent,prepareOldDevice:priorDeviceContentV8,fixture:freshHost()});
registerNativeScriptInventoryTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,oldInventory:priorNativeInventoryV8,inventory:projectZoneNativeInventory,oldApp:priorAppV8,app:composeAppReadView,oldOverview:priorOverviewV8,overview:renderHouseOverview,w04:JSON.parse(w04CallerFixtureJson)});
registerScriptReportCoherenceTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,previousOverview:priorScriptV1Overview,overview:renderHouseOverview,classify:nativeReportedStateStatus,w04:JSON.parse(w04CallerFixtureJson)});
registerSelectedStockPaneLifecycleTests({create:createSelectedStockPaneLifecycle,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan});
registerScriptScopeCoherenceTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,previousOverview:priorScriptV2Overview,overview:renderHouseOverview,w04:JSON.parse(w04CallerFixtureJson)});
registerIndependentScriptV2({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,legacyApp:priorAppV8,previousOverview:priorScriptV1Overview,overview:renderHouseOverview,legacyOverview:priorOverviewV8,classify:nativeReportedStateStatus,w04:JSON.parse(w04CallerFixtureJson)});
registerIndependentSelectedStockPaneLifecycle({create:createSelectedStockPaneLifecycle,prepareAliases:prepareStockScopeAliases,plan:existingNativeLayoutPlan,w04:JSON.parse(w04CallerFixtureJson),expectDesignSummary:true});
registerCombinedAppOptionsTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,priorApp:priorScriptV3App,app:composeAppReadView,priorOverview:priorScriptV3Overview,overview:renderHouseOverview,house:projectHouseState,styx:projectStyxModuleContext,common:freshHost(),computedW08:freshW08()});
registerIndependentCombinedAppHouseContextTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,legacyV8App:priorAppV8,legacyV8Overview:priorOverviewV8,scriptOnlyApp:priorScriptV3App,scriptOnlyOverview:priorScriptV3Overview,app:composeAppReadView,overview:renderHouseOverview,houseCore:projectHouseState,styx:projectStyxModuleContext,deviceInventory:projectZoneDeviceInventory,deviceVisual:renderZoneDeviceInventory,commonFixture:freshHost(),computed:freshW08()});
registerSelectedPaneAppRequestsTests({oldPane:priorStockPaneV7,pane:composeSelectedStockZonePane,app:composeAppReadView,host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,common:freshHost(),w04:JSON.parse(w04CallerFixtureJson),computedW08:freshW08(),plan:existingNativeLayoutPlan});
registerCombinedSelectedPaneIntegrationTests({create:createSelectedStockPaneLifecycle,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,plan:existingNativeLayoutPlan});
registerIndependentSelectedAppRequests({previous:priorStockPaneV7,current:composeSelectedStockZonePane,prepareAliases:prepareStockScopeAliases,common:freshHost(),plan:existingNativeLayoutPlan});
registerIndependentSelectedStockAppRequests({oldVertical:priorStockPaneV7,vertical:composeSelectedStockZonePane,create:createSelectedStockPaneLifecycle,prepareAliases:prepareStockScopeAliases,plan:existingNativeLayoutPlan,w04:JSON.parse(w04CallerFixtureJson)});

// Device mini-history ordinary successor: exact focused registrations only. All previous
// source/test checks and prior registrations retained. Test-only comparator
// modules are not production imports. Physical run remains separate.
registerDeviceMiniHistoryTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,inventory:projectZoneDeviceInventory,oldVisual:priorMiniHistoryV9Visual,visual:renderZoneDeviceInventory,commonFixture:freshHost(),computed:freshW08()});
registerSelectedDeviceHistoryBindingTests({vertical:composeSelectedStockZonePane,priorVertical:exactV9SelectedTestComparator,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan});
registerIndependentDeviceMiniHistory({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,inventory:projectZoneDeviceInventory,oldVisual:priorMiniHistoryV9Visual,visual:renderZoneDeviceInventory,commonFixture:freshHost(),computed:freshW08()});
registerIndependentSelectedMiniHistory({previous:exactV9SelectedTestComparator,current:composeSelectedStockZonePane,create:createSelectedStockPaneLifecycle,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan,overview:renderHouseOverview,scene:projectBrainScene,makeLayout:makeSceneLayout,computed:verticalFixtureComputedW08});

// One ordinary same-card and Styx-context successor. All prior registrations retained.
// The sole prior test replacement adds one cross-consumer method to its existing registration.
// Test-only original comparison graphs are not production imports. Physical run remains separate.
registerModuleTemplateOfferCardTests({vertical:composeSelectedStockZonePane,priorVertical:exactV10SelectedTemplateOfferComparator,append:appendSelectedModuleTemplateOffers,app:composeAppReadView,compose:composeProjectedZoneModuleView,projectZone:projectZoneRoleReferences,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan,prepareAliases:prepareStockScopeAliases});
registerIndependentN3CardTests({previous:exactV10SelectedTemplateOfferComparator,current:composeSelectedStockZonePane,append:appendSelectedModuleTemplateOffers,create:createSelectedStockPaneLifecycle,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan,compose:composeProjectedZoneModuleView,app:composeAppReadView});
registerModuleParameterDraftPreviewTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,composeOld:exactV10ComposerComparator,render:renderModuleDetail,renderOld:exactV10RendererComparator,draft:projectModuleParameterDraft,project:projectModuleParameters,current:composeSelectedStockZonePane,previous:exactV10WholeSelectedComparator,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan,computed:verticalFixtureComputedW08});
registerIndependentN4DraftView({priorCompose:exactV10ComposerComparator,compose:composeProjectedZoneModuleView,priorVertical:exactV10N3PriorN4Comparator,vertical:composeSelectedStockZonePane,render:renderModuleDetail,host:projectNativeZoneSnapshot,projectZone:projectZoneRoleReferences,projectDraft:projectModuleParameterDraft,fixture:verticalFixture,w04:JSON.parse(w04CallerFixtureJson),plan:existingNativeLayoutPlan,prepareAliases:prepareStockScopeAliases,appendN3:appendSelectedModuleTemplateOffers});
registerStyxExistingAppEvidenceTests({vertical:composeSelectedStockZonePane,priorApp:exactV10AppComparator,styx:projectStyxModuleContext,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,plan:existingNativeLayoutPlan});
registerIndependentStyxCrossContext({priorApp:exactV10AppComparator,app:composeAppReadView,project:projectZoneRoleReferences,compose:composeProjectedZoneModuleView,fixture:verticalFixture});
registerIndependentN3N4W09Cross({previous:exactV10WholeSelectedComparator,current:composeSelectedStockZonePane,create:createSelectedStockPaneLifecycle,prepareAliases:prepareStockScopeAliases,fixture:verticalFixture,plan:existingNativeLayoutPlan});

// New bounded ordinary Area-room reference tests; actual legacy V11 graph
// uses only the exact old test-only closure, never a second runtime source.
const areaV12Fixture = verticalFixtureModule.makeFactory(composeProjectedZoneModuleView,composeAppReadView,projectZoneRoleReferences,freshW08());
registerAreaRoomMeasurementTests({host:projectNativeZoneSnapshot,oldHost:areaV11OldHost,project:projectZoneRoleReferences,resolve:Z.resolveAreaMeasurementReferences,compose:composeProjectedZoneModuleView,oldCompose:areaV11OldCompose,app:composeAppReadView,oldApp:areaV11OldApp,overview:renderHouseOverview,oldOverview:areaV11OldOverview,inventory:projectZoneDeviceInventory,oldInventory:areaV11OldInventory,deviceVisual:renderZoneDeviceInventory,history:projectMeasurementHistory,oldHistory:areaV11OldHistory,nativeInventory:projectZoneNativeInventory,oldNativeInventory:areaV11OldNativeInventory,fixture:areaV12Fixture,vertical:composeSelectedStockZonePane,oldVertical:areaV11OldVertical,plan:existingNativeLayoutPlan,appendN3:appendSelectedModuleTemplateOffers});
// Focused historical V1 denial comparator, separate from V11 no-option graph.
registerAreaRoomIdentityConsistencyTests({host:projectNativeZoneSnapshot,oldHost:areaV1OldHost,resolve:Z.resolveAreaMeasurementReferences,oldResolve:areaV1OldResolve});
// Exact independent current oracle methods; no standalone loader registration.
registerIndependentAreaReferenceOracleTests({host:projectNativeZoneSnapshot,resolve:Z.resolveAreaMeasurementReferences,legacyHost:areaV11OldHost,oldV1Host:areaV1OldHost,oldV1Resolve:areaV1OldResolve});

// Exact ordinary V13 presentation methods. Old V12 design comparisons are
// test-only and retain the prior source, with existing unchanged fixture/data bindings.
registerProgressiveModuleDetailTests({render:renderModuleDetail,oldRender:designV12OldModule,host:projectNativeZoneSnapshot,rule:projectRuleFlow,parameters:projectModuleParameters,draft:projectModuleParameterDraft,attach:attachW08LearningResult,tools:moduleDetailDomTestTools,common:freshHost(),w08:freshW08()});
registerIndependentProgressiveModuleIntegration({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,appendN3:appendSelectedModuleTemplateOffers,projectHelper:projectNativeHelperMetadata,appendHelper:appendNativeHelperMetadataToModuleCard,common:freshHost(),w08:freshW08(),w04:JSON.parse(w04CallerFixtureJson)});
registerDevicePresentationTests({oldVisual:designV12OldDevice,visual:renderZoneDeviceInventory,host:projectNativeZoneSnapshot,inventory:projectZoneDeviceInventory,history:projectMeasurementHistory,make:visualInventoryFactory});
registerHouseOverviewCompactDesignTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,previousOverview:designV12OldHouse,overview:renderHouseOverview});
registerIndependentCompactHouse({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,previousOverview:designV12OldHouse,overview:renderHouseOverview});
registerIndependentDeviceGroupedPresentation({oldVisual:designV12OldDevice,visual:renderZoneDeviceInventory,host:projectNativeZoneSnapshot,inventory:projectZoneDeviceInventory,history:projectMeasurementHistory,make:visualInventoryFactory});

// Exact ordinary V14 additions; historical test changes retain their original registrations.
registerSharedMembershipBadgeTests({oldVisual:designV13OldDevice,visual:renderZoneDeviceInventory,oldVertical:designV13OldStockPane,vertical:composeSelectedStockZonePane,prepare:prepareStockZoneHostInput,host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,app:composeAppReadView,inventory:projectZoneDeviceInventory,plan:existingNativeLayoutPlan});
registerParameterDisclosureIdentityTests({host:projectNativeZoneSnapshot,compose:composeProjectedZoneModuleView,project:projectModuleParameters,render:renderModuleDetail,oldRender:designV13OldModule,common:freshHost()});
// New exact ordinary passive presentation entry; the bootstrap is pinned only here, not imported into the Node suite.
registerPassivePresentationEntryTests({mount:mountPilotSuitePresentation,vertical:composeSelectedStockZonePane,prepareAliases:prepareStockScopeAliases,plan:existingNativeLayoutPlan,w04:JSON.parse(w04CallerFixtureJson)});
// Exact ordinary semantic Brain addition, preserving the original fixture and scene registrations.
registerSemanticBrainMeshTests({mesh:semanticBrainMesh.BRAIN_DESIGN_MESH,geometryFor:semanticBrainMesh.getBrainDesignGeometry});
registerSemanticDesignClaimTests({scene:projectBrainScene,oldScene:priorV2BrainScene,provided:brainProvided,makeLayout:makeSceneLayout,geometryFor:semanticBrainMesh.getBrainDesignGeometry,projectW02:projectZoneRoleReferences,compose:composeProjectedZoneModuleView,app:composeAppReadView,inertDocument:moduleDetailDomTestTools.inertDocument});
registerSemanticBrainRendererTests({test,assert,visual:semanticBrainRenderer,mesh:semanticBrainMesh,bridge:projectBrainScene,compose:composeProjectedZoneModuleView,app:composeAppReadView,projectZone:projectZoneRoleReferences});
