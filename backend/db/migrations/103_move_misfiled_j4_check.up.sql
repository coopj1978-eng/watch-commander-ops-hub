-- A J4 check saved against the wrong appliance (Dec 2026). After checking one
-- appliance, the next appliance's check could open with the last one's kit,
-- and saving it filed that kit under the wrong appliance: check 18 (15 Dec)
-- holds B10P2's kit but was filed as B10P1, so the Salvage Sheets line it
-- raised went up on B10P1's board. The form and the hub now stop that
-- happening; this puts right what it got wrong, once.
--
-- A check whose kit all belongs to one other appliance moves to that
-- appliance, and so do the board lines it raised. Checks with no kit (the
-- MDU) and checks that match their appliance are left alone.

-- The board lines first, while their check still says where it was filed.
UPDATE equipment_defects d
   SET appliance_id = e.appliance_id,
       updated_at = NOW()
  FROM equipment_check_items ci, equipment_checks c, equipment_items e
 WHERE d.check_item_id = ci.id
   AND c.id = ci.check_id
   AND e.id = d.equipment_item_id
   AND d.defect_type = 'equipment'
   AND d.appliance_id = c.appliance_id
   AND e.appliance_id <> c.appliance_id
   AND c.id IN (
     SELECT ci2.check_id
       FROM equipment_check_items ci2
       JOIN equipment_checks c2 ON c2.id = ci2.check_id
       JOIN equipment_items e2 ON e2.id = ci2.equipment_item_id
      GROUP BY ci2.check_id, c2.appliance_id
     HAVING COUNT(DISTINCT e2.appliance_id) = 1
        AND MIN(e2.appliance_id) <> c2.appliance_id
   );

-- Then the checks themselves.
UPDATE equipment_checks c
   SET appliance_id = k.kit_appliance
  FROM (
    SELECT ci.check_id, MIN(e.appliance_id) AS kit_appliance
      FROM equipment_check_items ci
      JOIN equipment_checks c2 ON c2.id = ci.check_id
      JOIN equipment_items e ON e.id = ci.equipment_item_id
     GROUP BY ci.check_id, c2.appliance_id
    HAVING COUNT(DISTINCT e.appliance_id) = 1
       AND MIN(e.appliance_id) <> c2.appliance_id
  ) k
 WHERE c.id = k.check_id;
